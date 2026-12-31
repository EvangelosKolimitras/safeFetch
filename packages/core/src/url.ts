import type { InvalidReason } from "./errors.ts";

/** What a parameter of a path can be. */
export type ParamValue = string | number;
/** What a key of `search` can be: a list repeats the key, and `undefined` leaves it out. */
export type SearchValue = string | number | boolean | undefined | readonly (string | number | boolean)[];

/** What decides where a request goes. */
export interface UrlParts {
  readonly params?: Readonly<Record<string, ParamValue>> | undefined;
  readonly search?: Readonly<Record<string, SearchValue>> | undefined;
  readonly insecure?: boolean | undefined;
  /** A client's: what paths are added to. */
  readonly baseUrl?: string | undefined;
  /** A client's: where else it may send requests. */
  readonly origins?: readonly string[] | undefined;
}

/** Where the request goes, or why it can't. `shown` is the URL without anything secret. */
export type Resolved =
  | { readonly url: URL; readonly shown: string; /** Where a client's own headers go. */ readonly home: boolean; readonly basePath: string }
  | { readonly reason: InvalidReason; readonly why: string; readonly shown: string };

const PROTOCOLS = new Set(["http:", "https:", "blob:", "data:"]);
const ABSOLUTE = /^[a-z][a-z\d+.-]*:\/\//i;
const LOCAL = /^(?:localhost|.+\.localhost|127(?:\.\d+){3}|\[::1\])$/;

/** @param fallback - Where relative URLs belong when there is no page */
export function resolveUrl(given: string | URL, parts: UrlParts, fallback?: string): Resolved {
  const { params = {}, search, insecure, baseUrl, origins = [] } = parts;
  const text = String(given);
  const no = (reason: InvalidReason, why: string): Resolved => ({ reason, why, shown: redactText(text) });

  // The parameters first: what they say must not be read as a part of the URL
  let path = text;
  if (typeof given !== "string") {
    if (Object.keys(params).length > 0) return no("invalid-param", "a URL object has no parameters: write the path as text");
  } else {
    const [, before = "", after = ""] = /^([^?#]*)(.*)$/s.exec(text) ?? [];
    const left = new Set(Object.keys(params));
    let wrong: Resolved | undefined;
    path = before.replaceAll(/\/:([^/]+)/g, (_, name: string) => {
      left.delete(name);
      const value = Object.hasOwn(params, name) ? params[name] : undefined;
      const filled = value === undefined || (typeof value === "number" && !Number.isFinite(value)) ? "" : String(value);
      if (filled === "") wrong ??= no("invalid-param", `the path's parameter ${JSON.stringify(name)} has no value`);
      if (filled === "." || filled === "..") wrong ??= no("path-traversal", `the parameter ${JSON.stringify(name)} is ${JSON.stringify(filled)}, which leads to another path`);
      return `/${encodeURIComponent(filled.toWellFormed())}`;
    }) + after;
    if (wrong !== undefined) return wrong;
    const [extra] = left;
    if (extra !== undefined) return no("invalid-param", `the path has no parameter ${JSON.stringify(extra)}`);
  }

  const page = pageUrl();
  const base = baseUrl === undefined ? undefined : parse(baseUrl, page, fallback);
  if (baseUrl !== undefined && base === undefined) return no("invalid-url", "the client's baseUrl isn't a URL that can be requested");
  const basePath = base?.pathname.replace(/\/+$/, "") ?? "";
  // Added to the base, never resolved against it: "//evil.com" would be another server
  const url = base === undefined || ABSOLUTE.test(path) ? parse(path, page, fallback) : parse(`${base.origin}${basePath}${path.startsWith("/") ? "" : "/"}${path}`);

  // Before anything is thrown: what fetch() throws has the URL in it, secrets and all
  if (url === undefined) return no("invalid-url", "not a URL that can be requested");
  if (url.username !== "" || url.password !== "") return no("credentials-in-url", "a user name or password in a URL ends up in logs: send them in a header");
  const home = base === undefined || url.origin === base.origin;
  if (!home && !origins.some((origin) => parse(origin)?.origin === url.origin)) return no("origin-not-allowed", `this client only sends requests to ${[base.origin, ...origins].join(", ")}`);
  if (home && !`${url.pathname}/`.startsWith(`${basePath}/`)) return no("path-traversal", "the path leads out of the client's baseUrl");
  if (url.protocol === "http:" && insecure !== true && !LOCAL.test(url.hostname) && url.origin !== parse(page ?? "")?.origin)
    return no("insecure-url", "http:// can be read and changed on its way: use https://, or say insecure: true");

  if (search !== undefined) {
    if (url.search !== "") return no("duplicate-search", "the URL has a ? already: put all of it into search");
    for (const [key, value] of Object.entries(search)) {
      for (const one of Array.isArray(value) ? value : [value]) if (one !== undefined) url.searchParams.append(key, String(one));
    }
  }
  return { url, shown: redact(url), home, basePath };
}

/** The page's URL; there is none on a server. */
const pageUrl = (): string | undefined => (typeof document === "object" ? document.baseURI : globalThis.location?.href);

function parse(url: string, ...bases: readonly (string | undefined)[]): URL | undefined {
  for (const base of bases.length === 0 ? [undefined] : bases) {
    if (!URL.canParse(url, base)) continue;
    const parsed = new URL(url, base);
    return PROTOCOLS.has(parsed.protocol) ? parsed : undefined;
  }
  return undefined;
}

/** A URL without the values in its query, or anything after `#`. */
function redact(url: URL): string {
  if (url.protocol === "data:") return "data:…";
  const keys = [...url.searchParams.keys()].map((key) => `${encodeURIComponent(key)}=…`);
  return `${url.origin === "null" ? `${url.protocol}//${url.host}` : url.origin}${url.pathname}${keys.length === 0 ? "" : `?${keys.join("&")}`}`;
}

/** The same for what isn't a URL. */
const redactText = (text: string): string => text.replace(/[?#].*$/s, "?…").replace(/\/\/[^/]*@/, "//…@").slice(0, 200);
