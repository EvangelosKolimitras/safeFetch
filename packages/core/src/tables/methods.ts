// Written by `bun run tables` from https://www.iana.org/assignments/http-methods and scripts/sources.ts. Don't edit.

/** Every registered method `fetch()` can send, and whether it changes nothing (`safe`) and may be sent twice (`idempotent`). */
export interface Methods {
  /** RFC 3744, Section 8.1 */
  readonly "ACL": { readonly safe: false; readonly idempotent: true };
  /** RFC 3253, Section 12.6 */
  readonly "BASELINE-CONTROL": { readonly safe: false; readonly idempotent: true };
  /** RFC 5842, Section 4 */
  readonly "BIND": { readonly safe: false; readonly idempotent: true };
  /** RFC 3253, Section 9.4 */
  readonly "CHECKIN": { readonly safe: false; readonly idempotent: true };
  /** RFC 3253, Section 8.8 */
  readonly "CHECKOUT": { readonly safe: false; readonly idempotent: true };
  /** RFC 4918, Section 9.8 */
  readonly "COPY": { readonly safe: false; readonly idempotent: true };
  /** RFC 9110, Section 9.3.5 */
  readonly "DELETE": { readonly safe: false; readonly idempotent: true };
  /** RFC 9110, Section 9.3.1 */
  readonly "GET": { readonly safe: true; readonly idempotent: true };
  /** RFC 9110, Section 9.3.2 */
  readonly "HEAD": { readonly safe: true; readonly idempotent: true };
  /** RFC 3253, Section 8.2 */
  readonly "LABEL": { readonly safe: false; readonly idempotent: true };
  /** RFC 2068, Section 19.6.1.2 */
  readonly "LINK": { readonly safe: false; readonly idempotent: true };
  /** RFC 4918, Section 9.10 */
  readonly "LOCK": { readonly safe: false; readonly idempotent: false };
  /** RFC 3253, Section 11.2 */
  readonly "MERGE": { readonly safe: false; readonly idempotent: true };
  /** RFC 3253, Section 13.5 */
  readonly "MKACTIVITY": { readonly safe: false; readonly idempotent: true };
  /** RFC 4791, Section 5.3.1; RFC 8144, Section 2.3 */
  readonly "MKCALENDAR": { readonly safe: false; readonly idempotent: true };
  /** RFC 4918, Section 9.3; RFC 5689, Section 3; RFC 8144, Section 2.3 */
  readonly "MKCOL": { readonly safe: false; readonly idempotent: true };
  /** RFC 4437, Section 6 */
  readonly "MKREDIRECTREF": { readonly safe: false; readonly idempotent: true };
  /** RFC 3253, Section 6.3 */
  readonly "MKWORKSPACE": { readonly safe: false; readonly idempotent: true };
  /** RFC 4918, Section 9.9 */
  readonly "MOVE": { readonly safe: false; readonly idempotent: true };
  /** RFC 9110, Section 9.3.7 */
  readonly "OPTIONS": { readonly safe: true; readonly idempotent: true };
  /** RFC 3648, Section 7 */
  readonly "ORDERPATCH": { readonly safe: false; readonly idempotent: true };
  /** RFC 5789, Section 2 */
  readonly "PATCH": { readonly safe: false; readonly idempotent: false };
  /** RFC 9110, Section 9.3.3 */
  readonly "POST": { readonly safe: false; readonly idempotent: false };
  /** RFC 4918, Section 9.1; RFC 8144, Section 2.1 */
  readonly "PROPFIND": { readonly safe: true; readonly idempotent: true };
  /** RFC 4918, Section 9.2; RFC 8144, Section 2.2 */
  readonly "PROPPATCH": { readonly safe: false; readonly idempotent: true };
  /** RFC 9110, Section 9.3.4 */
  readonly "PUT": { readonly safe: false; readonly idempotent: true };
  /** RFC 10008, Section 2 */
  readonly "QUERY": { readonly safe: true; readonly idempotent: true };
  /** RFC 5842, Section 6 */
  readonly "REBIND": { readonly safe: false; readonly idempotent: true };
  /** RFC 3253, Section 3.6; RFC 8144, Section 2.1 */
  readonly "REPORT": { readonly safe: true; readonly idempotent: true };
  /** RFC 5323, Section 2 */
  readonly "SEARCH": { readonly safe: true; readonly idempotent: true };
  /** RFC 5842, Section 5 */
  readonly "UNBIND": { readonly safe: false; readonly idempotent: true };
  /** RFC 3253, Section 4.5 */
  readonly "UNCHECKOUT": { readonly safe: false; readonly idempotent: true };
  /** RFC 2068, Section 19.6.1.3 */
  readonly "UNLINK": { readonly safe: false; readonly idempotent: true };
  /** RFC 4918, Section 9.11 */
  readonly "UNLOCK": { readonly safe: false; readonly idempotent: true };
  /** RFC 3253, Section 7.1 */
  readonly "UPDATE": { readonly safe: false; readonly idempotent: true };
  /** RFC 4437, Section 7 */
  readonly "UPDATEREDIRECTREF": { readonly safe: false; readonly idempotent: true };
  /** RFC 3253, Section 3.5 */
  readonly "VERSION-CONTROL": { readonly safe: false; readonly idempotent: true };
}

/** The methods that may do something twice when they are sent twice. */
export const NOT_IDEMPOTENT: readonly (keyof Methods)[] = ["LOCK","PATCH","POST"];
