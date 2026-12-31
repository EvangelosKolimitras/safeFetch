import type { FetchError, HttpOf, FailureStatus, Network, Timeout, Aborted, Parse, Failed2 } from "./match";
type Errs = { 422: { fields: string[] } }; type Http<E> = HttpOf<E, FailureStatus | "other">;
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
const is = <T extends true>() => {};
declare const f: Failed2<Errs, "http" | "network" | "timeout" | "parse">; declare const small: Failed2<{}, "network" | "timeout">;
// good
export const all = f.match({ http: (e) => { is<Equal<typeof e, Http<{ 422: { fields: string[] } }>>>(); return 1; }, network: () => "a", timeout: () => "b", parse: (e) => e.text });
is<Equal<typeof all, string | number>>();
export const some = f.match({ 404: (e) => e.name, "5xx": (e) => { is<Equal<typeof e.class, "5xx">>(); return 1; }, http: (e) => { is<Equal<typeof e.class, "3xx" | "4xx" | "other">>(); return 1; }, _: (e) => { is<Equal<typeof e, Network | Timeout | Parse>>(); return 1; } });
small.match({ network: () => 1, _: (e) => { is<Equal<typeof e, Timeout>>(); } });
// bad: each line must report
f.match({ http: () => 1, network: () => 1, timeout: () => 1 });              // parse missing
f.match({ 404: () => 1, network: () => 1, timeout: () => 1, parse: () => 1 }); // http missing
f.match({ aborted: () => 1, _: () => 1 });                                   // can't happen
f.match({ 441: () => 1, _: () => 1 });                                       // no such status
f.match({ 444: () => 1, _: () => 1 });                                       // never reaches a client
f.match({ http: () => 1, network: () => 1, timeout: () => 1, parse: () => 1, _: () => 1 }); // dead _
f.match({ 200: () => 1, _: () => 1 });                                       // not a failure
f.match({ 404: (e) => e.retryAfter, _: () => 1 });                           // no such field
f.match({ 409: (e) => e.data, _: () => 1 });                                 // not declared
small.match({ 404: () => 1, _: () => 1 });                                   // no http here
f.match({ 404: (e) => e.name, _: (e) => e.offline });                        // not on all
