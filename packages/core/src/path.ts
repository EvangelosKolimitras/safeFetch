import type { ParamValue } from "./url.ts";
import type { Wrong } from "./wrong.ts";

type Names<Path extends string> =
  Path extends `${string}/:${infer Rest}`
    ? Rest extends `${infer Name}/${infer More}` ? Name | Names<`/${More}`> : Rest
    : never;
type Before<Path extends string, Mark extends string> = Path extends `${infer Start}${Mark}${string}` ? Start : Path;

/** The names of a path's parameters: `"id"` for `"/users/:id"`. */
export type ParamNames<Path extends string> = string extends Path ? never : Names<Before<Before<Path, "#">, "?">>;

/** `params`, needed exactly when the path has some. */
export type ParamsOf<Path extends string> =
  string extends Path ? { readonly params?: Readonly<Record<string, ParamValue>> }
  : [ParamNames<Path>] extends [never] ? unknown
  : { readonly params: { readonly [Name in ParamNames<Path>]: ParamValue } };

/** `params` as given, with a message at those the path doesn't have. */
export type CheckedParams<Path extends string, Given> = {
  readonly [Name in keyof Given]: string extends Path ? unknown : Name extends ParamNames<Path> ? unknown : Wrong<"the path has no such parameter">;
};

type After<Host extends string> = Host | `${Host}${":" | "/" | "?" | "#"}${string}`;
type Local = After<"localhost" | "127.0.0.1" | "[::1]">;
type Authority<Url extends string> = Url extends `${string}://${infer Rest}` ? Before<Before<Rest, "/">, "?"> : never;

/** What is wrong with a URL whatever it is for; `Insecure` when `http://` is fine. */
export type UrlFault<Url extends string, Insecure, HasSearch> =
  string extends Url ? never
  : [Authority<Url>] extends [never] ? SearchFault<Url, HasSearch>
  : Authority<Url> extends `${string}@${string}` ? Wrong<"a user name or password in a URL ends up in logs: send them in a header">
  : Url extends `http://${infer Host}`
    ? Host extends Local ? SearchFault<Url, HasSearch>
      : Insecure extends true ? SearchFault<Url, HasSearch>
      : Wrong<"http:// can be read and changed on its way: use https://, or say insecure: true">
    : SearchFault<Url, HasSearch>;
type SearchFault<Url extends string, HasSearch> = HasSearch extends true ? Url extends `${string}?${string}` ? Wrong<"the URL has a ? already: put all of it into search"> : never : never;

/** What is wrong with a path given to a client that sends to `Homes`. */
export type PathFault<Path extends string, Homes extends string> =
  string extends Path ? never
  : Path extends `/${string}` ? never
  : Path extends `${"http" | "https"}://${string}`
    ? string extends Homes ? never : Path extends `${Homes}${string}` ? never : Wrong<"another server: add it to the client's origins">
    : Wrong<"a path starts with /">;
