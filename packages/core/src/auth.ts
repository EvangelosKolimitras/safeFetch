import type { HttpMethod } from "./method.ts";
import type { RequestHeader } from "./tables/headers.ts";

/**
 * Something nobody should read in a log: as text or JSON it is `[redacted]`.
 *
 * @example
 * ```ts
 * const key = secret("abc");
 * key.reveal(); // "abc"
 * JSON.stringify({ key }); // {"key":"[redacted]"}
 * ```
 */
export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  /** The value itself. */
  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return "[redacted]";
  }

  toJSON(): string {
    return "[redacted]";
  }
}

/**
 * Wrap a token or password, so it can't end up in a log by accident.
 *
 * @example
 * ```ts
 * const key = secret(process.env["API_KEY"] ?? "");
 * console.log(`${key}`); // [redacted]
 * const api = createClient({ baseUrl: "https://api.example.com", auth: bearer({ token: key }) });
 * ```
 */
export function secret(value: string): Secret {
  return new Secret(value);
}

/** Why there were no credentials to send. */
export type AuthReason =
  /** There is no token: nobody is logged in. */
  | "no-credentials"
  /** Your own function for the token or the headers threw. */
  | "credentials-failed"
  /** `refresh()` threw, or gave a failure. */
  | "refresh-failed";

/** What credentials may depend on: a signature is made of these. */
export interface AuthRequest {
  readonly method: HttpMethod;
  /** The whole URL, query and all. */
  readonly url: string;
  /** The body, if it is text. */
  readonly body: string | undefined;
}

interface Granted {
  readonly headers: Readonly<Record<string, string>>;
  /** Which credentials these are: refreshing them makes the next ones. */
  readonly round: number;
}
interface Denied {
  readonly reason: AuthReason;
  readonly cause: unknown;
  readonly why: string;
}

declare const AUTH: unique symbol;

/** How requests say who sends them, from {@link bearer}, {@link basic} or {@link custom}. */
export interface Auth {
  readonly [AUTH]: true;
  /** @internal Whether other credentials can be had when the server refuses these. */
  readonly renews: boolean;
  /** @internal @param refused - the round of the credentials the server refused */
  readonly authorize: (request: AuthRequest, refused: number | undefined) => Promise<Granted | Denied>;
}

/** A {@link bearer} that keeps its token itself. */
export interface TokenAuth extends Auth {
  /** Use this token from now on, such as after a login. */
  set(token: string | Secret): void;
  /** Forget the token, such as after a logout. */
  clear(): void;
}

/** Any failed result: `refresh()` may return the one it got. */
interface Failed {
  readonly ok: false;
  readonly error: unknown;
}
type MaybePromise<T> = T | Promise<T>;
type MaybeToken = string | Secret | null | undefined;
/** Gets a new token, or gives the failure that kept it from doing so. */
type Refresh = () => Promise<string | Secret | Failed>;

const reveal = (value: string | Secret): string => (typeof value === "string" ? value : value.reveal());

/**
 * One refresh at a time, whoever asks: a second one with the same refresh
 * token looks like theft to many servers, and ends the session.
 */
function makeAuth(headersFor: (request: AuthRequest) => MaybePromise<Readonly<Record<string, string>> | undefined>, refresh: (() => Promise<Failed | undefined>) | undefined): Auth {
  let round = 0;
  let running: Promise<Denied | undefined> | undefined;
  const renew = (refreshes: () => Promise<Failed | undefined>): Promise<Denied | undefined> => running ??= (async () => {
    try {
      const failed = await refreshes();
      if (failed !== undefined) return { reason: "refresh-failed", cause: failed.error, why: "refresh() gave a failure" } as const;
      round++;
      return undefined;
    } catch (cause) {
      return { reason: "refresh-failed", cause, why: "refresh() threw" } as const;
    } finally {
      running = undefined;
    }
  })();
  const auth: Omit<Auth, typeof AUTH> = {
    renews: refresh !== undefined,
    async authorize(request, given) {
      let refused = given, refreshed = false;
      for (;;) {
        if (refresh !== undefined && (running !== undefined || refused === round)) {
          const denied = await renew(refresh);
          if (denied !== undefined) return denied;
          refreshed = true;
        }
        const asked = round;
        let headers;
        try {
          headers = await headersFor(request);
        } catch (cause) {
          return { reason: "credentials-failed", cause, why: "getting the credentials threw" };
        }
        if (headers !== undefined) return { headers, round: asked };
        if (refresh === undefined || refreshed) {
          return { reason: "no-credentials", cause: undefined, why: refreshed ? "there are still no credentials after refresh()" : "there are no credentials" };
        }
        refused = asked;
      }
    },
  };
  return auth as Auth;
}

/** What {@link bearer} takes when it keeps the token itself. */
export interface TokenOptions {
  /** The token to start with. Leave it out if `refresh` or `set()` brings the first one. */
  readonly token?: MaybeToken;
  /** Gets a new token when the server answers 401, or there is none yet. Return the failure if it can't. */
  readonly refresh?: Refresh;
}
/** What {@link bearer} takes when you keep the token. */
export interface TokenSourceOptions {
  /** Asked before each request. Nothing means that nobody is logged in. */
  readonly token: () => MaybePromise<MaybeToken>;
  /** Gets a new token when the server answers 401, or there is none yet, and stores it where `token` looks. Return the failure if it can't. */
  readonly refresh?: Refresh;
}

/**
 * A token with every request, as `Authorization: Bearer`. With `refresh`, a
 * 401 gets a new one and sends the request again, once. However many requests
 * need it, there is one refresh at a time, and all of them wait for it.
 *
 * `refresh` must not wait for a request of the same client: that one would
 * wait for the refresh. Use `safeFetch`, or say `auth: false`.
 *
 * @example
 * ```ts
 * import { bearer, createClient, safeFetch } from "@osofos/safefetch";
 * import { object, string } from "@osofos/safefetch/check";
 *
 * const auth = bearer({
 *   refresh: async () => {
 *     const fresh = await safeFetch("/auth/refresh", { method: "POST", schema: object({ token: string }) });
 *     return fresh.ok ? fresh.data.token : fresh;
 *   },
 * });
 * const api = createClient({ baseUrl: "/api", auth });
 * auth.clear(); // on logout
 * ```
 */
export function bearer(options: TokenSourceOptions): Auth;
export function bearer(options: TokenOptions): TokenAuth;
export function bearer({ token, refresh }: TokenOptions | TokenSourceOptions): Auth | TokenAuth {
  const isAsked = typeof token === "function";
  let kept = isAsked ? undefined : token;
  /** For a `token()` that still gives the one a refresh replaced. */
  let replaced: { readonly old: string; readonly fresh: string } | undefined;
  /** The token last sent, and how often it was set by hand. */
  let last: string | undefined, sets = 0;
  const auth = makeAuth(async () => {
    const given = isAsked ? await token() : kept;
    if (given === undefined || given === null || reveal(given) === "") return undefined;
    const value = reveal(given);
    last = value === replaced?.old ? replaced.fresh : value;
    return { Authorization: `Bearer ${last}` };
  }, refresh && (async () => {
    const before = sets;
    const fresh = await refresh();
    if (typeof fresh !== "string" && !(fresh instanceof Secret)) return fresh;
    if (isAsked) replaced = last === undefined ? undefined : { old: replaced?.fresh === last ? replaced.old : last, fresh: reveal(fresh) };
    // Someone logged in or out meanwhile: this token is of the session before
    else if (sets === before) kept = fresh;
    return undefined;
  }));
  if (isAsked) return auth;
  const put = (value: MaybeToken): void => {
    kept = value;
    sets++;
  };
  return Object.assign(auth, { set: put, clear: () => put(undefined) });
}

/**
 * A user name and password with every request, as `Authorization: Basic`.
 *
 * @example
 * ```ts
 * const auth = basic({ username: "ada", password: secret(password) });
 * const api = createClient({ baseUrl: "https://api.example.com", auth });
 * ```
 */
export function basic(credentials: { readonly username: string; readonly password: string | Secret }): Auth {
  return makeAuth(() => {
    const { username, password } = credentials;
    if (username.includes(":")) throw new TypeError("a user name for Basic can't have a colon in it: it ends the name");
    const bytes = new TextEncoder().encode(`${username}:${reveal(password)}`);
    return { Authorization: `Basic ${btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))}` };
  }, undefined);
}

/** Headers with credentials in them. */
export type AuthHeaders = { readonly [Name in RequestHeader]?: string | Secret } | Readonly<Record<string, string | Secret>>;

/**
 * Credentials of any other kind: an API key, a signature, or a session in a
 * cookie that has to be renewed.
 *
 * When a server redirects to another one, `fetch()` takes `Authorization`
 * out and leaves other headers in. If that could happen, set
 * `redirect: "error"`.
 *
 * @example
 * ```ts
 * const auth = custom({ headers: () => ({ "X-Api-Key": key }) });
 * ```
 */
export function custom(options: {
  /** Asked before each try. Nothing means that there are no credentials. */
  readonly headers: (request: AuthRequest) => MaybePromise<AuthHeaders | null | undefined>;
  /** Makes `headers` give others when the server answers 401. Return the failure if it can't. */
  readonly refresh?: () => Promise<void | Failed>;
}): Auth {
  const { headers, refresh } = options;
  return makeAuth(async (request) => {
    const given = await headers(request);
    return given === undefined || given === null ? undefined : Object.fromEntries(Object.entries(given).map(([name, value]: [string, string | Secret]) => [name, reveal(value)]));
  }, refresh && (async () => (await refresh()) ?? undefined));
}
