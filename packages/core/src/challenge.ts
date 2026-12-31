import { AUTH_SCHEMES, type AuthScheme } from "./tables/auth-schemes.ts";

/** One way the server accepts to authenticate, from `WWW-Authenticate`. */
interface ChallengeOf<Scheme extends string> {
  /** How to authenticate. */
  readonly scheme: Scheme;
  /** The part of the site the credentials are for. */
  readonly realm: string | undefined;
  /** What some schemes send in place of parameters, such as Negotiate. */
  readonly token: string | undefined;
  /** Every parameter, names in lower case. */
  readonly params: Readonly<Record<string, string>>;
}

/** A user name and a password. */
export interface BasicChallenge extends ChallengeOf<"Basic"> {
  /** The encoding the server wants, `"UTF-8"` when it says one. */
  readonly charset: string | undefined;
}

/** An access token. */
export interface BearerChallenge extends ChallengeOf<"Bearer"> {
  /** What the token has to allow. */
  readonly scope: string | undefined;
  /** What was wrong with the token that was sent; `undefined` when none was. */
  readonly error: "invalid_request" | "invalid_token" | "insufficient_scope" | (string & {}) | undefined;
  /** The same for a developer to read. */
  readonly errorDescription: string | undefined;
}

/** A hashed password. */
export interface DigestChallenge extends ChallengeOf<"Digest"> {
  /** What the server wants in the answer, so that it can't be used again. */
  readonly nonce: string | undefined;
  /** To be sent back as it is. */
  readonly opaque: string | undefined;
  /** The hash to use, such as `SHA-256`; MD5 when left out. */
  readonly algorithm: string | undefined;
  /** What the hash may cover: `auth`, `auth-int`. */
  readonly qop: readonly string[];
  /** The password was right and the nonce too old. */
  readonly stale: boolean;
}

/** A scheme that isn't registered. */
export interface OtherChallenge extends ChallengeOf<"other"> {
  /** What the server called it. */
  readonly name: string;
}

type Generic<Scheme> = Scheme extends AuthScheme ? ChallengeOf<Scheme> : never;

/** One way the server accepts to authenticate, told apart by `scheme`. */
export type Challenge = BasicChallenge | BearerChallenge | DigestChallenge | Generic<Exclude<AuthScheme, "Basic" | "Bearer" | "Digest">> | OtherChallenge;

const TOKEN = "[!#$%&'*+\\-.^_`|~0-9A-Za-z]+";

/** `WWW-Authenticate` as a list. What isn't one, and everything after it, is left out. */
export function parseChallenges(header: string): readonly Challenge[] {
  const scheme = new RegExp(`[\\s,]*(${TOKEN})(?=[\\s,]|$)`, "y");
  const token = /[ \t]+([A-Za-z0-9\-._~+/]+=*)[ \t]*(?=,|$)/y;
  const param = new RegExp(`[\\s,]*(${TOKEN})[ \\t]*=[ \\t]*(?:(${TOKEN})|"((?:[^"\\\\]|\\\\.)*)")(?=[\\s,]|$)`, "y");
  let at = 0;
  const next = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const found = pattern.exec(header);
    if (found !== null) at = pattern.lastIndex;
    return found;
  };

  const challenges: Challenge[] = [];
  for (let name = next(scheme)?.[1]; name !== undefined; name = next(scheme)?.[1]) {
    const params: Record<string, string> = Object.create(null);
    const single = next(token)?.[1];
    if (single === undefined) {
      for (let found = next(param); found !== null; found = next(param)) {
        params[(found[1] ?? "").toLowerCase()] ??= found[2] ?? (found[3] ?? "").replaceAll(/\\(.)/g, "$1");
      }
    }
    challenges.push(describe(name, single, params));
  }
  return challenges;
}

function describe(name: string, token: string | undefined, params: Readonly<Record<string, string>>): Challenge {
  const scheme = AUTH_SCHEMES.find((known) => known.toLowerCase() === name.toLowerCase());
  const shared = { realm: params["realm"], token, params };
  switch (scheme) {
    case undefined: return { scheme: "other", name, ...shared };
    case "Basic": return { scheme, ...shared, charset: params["charset"] };
    case "Bearer": return { scheme, ...shared, scope: params["scope"], error: params["error"], errorDescription: params["error_description"] };
    case "Digest": return {
      scheme, ...shared, nonce: params["nonce"], opaque: params["opaque"], algorithm: params["algorithm"],
      qop: params["qop"]?.split(",").map((one) => one.trim()) ?? [], stale: params["stale"]?.toLowerCase() === "true",
    };
    default: return { scheme, ...shared };
  }
}
