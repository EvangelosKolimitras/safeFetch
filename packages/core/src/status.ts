import { STATUS_NAMES, type StatusNames } from "./tables/status.ts";

/** Every status code there is: the registered ones and those vendors use anyway. */
export type HttpStatus = keyof StatusNames;

/** The name of a status code: `StatusName<404>` is `"Not Found"`. A code two vendors use differently has both names. */
export type StatusName<S extends HttpStatus = HttpStatus> = StatusNames[S];

/** The class of a status code; `"other"` for one outside 100 to 599, such as LinkedIn's 999. */
export type StatusClass<S extends HttpStatus = HttpStatus> =
  `${S}` extends `${infer Digit extends "1" | "2" | "3" | "4" | "5"}${string}` ? `${Digit}xx` : "other";

type InClass<C extends string> = { [S in HttpStatus]: StatusClass<S> extends C ? S : never }[HttpStatus];

/** The 1xx codes. `fetch()` never shows them. */
export type InformationalStatus = InClass<"1xx">;
/** The 2xx codes. */
export type SuccessStatus = InClass<"2xx">;
/** The 3xx codes. */
export type RedirectStatus = InClass<"3xx">;
/** The 4xx codes. */
export type ClientErrorStatus = InClass<"4xx">;
/** The 5xx codes. */
export type ServerErrorStatus = InClass<"5xx">;

/** Every status an answer can fail with: all but 1xx, 2xx, and 444, which nginx only writes to its log. */
export type FailureStatus = Exclude<HttpStatus, InformationalStatus | SuccessStatus | 444>;

/** The class of a failed answer. */
export type FailureClass = "3xx" | "4xx" | "5xx" | "other";

const inClass = (code: number, digit: number): boolean => isHttpStatus(code) && Math.floor(code / 100) === digit;

/**
 * Whether a number is a status code somebody uses.
 *
 * @example
 * ```ts
 * isHttpStatus(404); // true
 * isHttpStatus(441); // false: nobody uses it
 * ```
 */
export function isHttpStatus(code: number): code is HttpStatus {
  return Object.hasOwn(STATUS_NAMES, code);
}
/**
 * Whether a number is a known 2xx code.
 *
 * @example
 * ```ts
 * isSuccess(201); // true
 * ```
 */
export function isSuccess(code: number): code is SuccessStatus {
  return inClass(code, 2);
}
/**
 * Whether a number is a known 3xx code.
 *
 * @example
 * ```ts
 * isRedirect(304); // true
 * ```
 */
export function isRedirect(code: number): code is RedirectStatus {
  return inClass(code, 3);
}
/**
 * Whether a number is a known 4xx code.
 *
 * @example
 * ```ts
 * isClientError(404); // true
 * ```
 */
export function isClientError(code: number): code is ClientErrorStatus {
  return inClass(code, 4);
}
/**
 * Whether a number is a known 5xx code.
 *
 * @example
 * ```ts
 * isServerError(503); // true
 * ```
 */
export function isServerError(code: number): code is ServerErrorStatus {
  return inClass(code, 5);
}
/**
 * Whether a number is a known code an answer can fail with.
 *
 * @example
 * ```ts
 * isFailureStatus(422); // true
 * ```
 */
export function isFailureStatus(code: number): code is FailureStatus {
  return isHttpStatus(code) && code >= 300 && code !== 444;
}

/**
 * The name of a status code.
 *
 * @example
 * ```ts
 * statusName(404); // "Not Found"
 * ```
 */
export function statusName<S extends HttpStatus>(code: S): StatusName<S> {
  return STATUS_NAMES[code];
}

/** The class a number belongs to, known code or not: [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110#section-15) has clients treat an unknown one as its class. */
export function failureClass(code: number): FailureClass {
  if (code >= 300 && code < 400) return "3xx";
  if (code >= 400 && code < 500) return "4xx";
  return code >= 500 && code < 600 ? "5xx" : "other";
}
