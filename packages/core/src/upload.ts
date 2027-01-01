/**
 * Uploads that say how far they are. `fetch()` can't tell, so these go through
 * `XMLHttpRequest`, and only work in a browser. Everything else is as with
 * `safeFetch()`: the same options, the same failures, the same `match()`.
 *
 * @example
 * ```ts
 * import { upload } from "@osofos/safefetch/upload";
 *
 * const sent = await upload("/api/photos", {
 *   body: file,
 *   onUpload: ({ loaded, total }) => { bar.value = total === undefined ? 0 : loaded / total; },
 * });
 * if (!sent.ok) return sent.match({ 413: () => "This photo is too big", _: (e) => e.message });
 * ```
 *
 * @module
 */
import type { Merged } from "./client.ts";
import type { Carried, Carrier, Progress } from "./hooks.ts";
import type { AnswerOptions, Checked, CheckedUrl, ErrorSchemas, GivenOptions, Or, Presence, RequestOptions, ResultOf, SendOptions } from "./options.ts";
import type { ParamsOf } from "./path.ts";
import { responseOf } from "./response.ts";
import type { Failure, Success } from "./result.ts";
import type { Schema } from "./schema.ts";
import { send } from "./send.ts";
import type { Wrong } from "./wrong.ts";

export type { Carrier, Progress } from "./hooks.ts";

/** The options only `fetch()` knows. */
type FetchOnly = "cache" | "integrity" | "keepalive" | "mode" | "redirect" | "referrer" | "referrerPolicy";
/** What `XMLHttpRequest` does anyway. */
const SAME: Readonly<Record<string, unknown>> = { redirect: "follow", mode: "cors", cache: "default", keepalive: false };

/** What {@link upload} takes. */
export interface UploadOptions extends Omit<SendOptions, FetchOnly | "method" | "body" | "credentials" | "dedupe" | "cacheFor">, AnswerOptions {
  /** `"POST"` when left out. */
  readonly method?: "POST" | "PUT" | "PATCH";
  /** A file, a form, text. Not a stream: a browser can't say how far one is. */
  readonly body?: Exclude<BodyInit, ReadableStream>;
  /** `"include"` sends cookies to another origin too. `XMLHttpRequest` can't leave them out. */
  readonly credentials?: "same-origin" | "include";
  /** Called as the body is sent. */
  readonly onUpload: (progress: Progress) => void;
}

/** What {@link upload} infers its options as. */
export type GivenUpload = Omit<UploadOptions, "schema" | "errors"> & { readonly schema?: unknown; readonly errors?: unknown };

type Method<O> = O extends { readonly method: infer M } ? M : "POST";
type Full<O> = Merged<{}, O, Method<O>>;
/** Every option there is, and none that was given: all TypeScript has left when one of them is wrong, or not looked at yet. */
type CheckedUpload<O, Path extends string> = [keyof GivenUpload] extends [keyof O] ? O : {
  readonly [K in keyof O]:
    K extends "onUpload" ? O[K]
    : K extends FetchOnly | "dedupe" | "cacheFor" ? Wrong<"an upload doesn't have this option">
    : K extends keyof Checked<O> ? Checked<O, Path, Full<O>, GivenOptions>[K] : never;
};
type Sends<Url extends string, O> = Presence<O, "json"> | Presence<O, "body"> extends "no" ? Wrong<"there is nothing to upload: add a body"> : CheckedUrl<Url, O>;

/**
 * Send a file and say how far it is. While it moves it may take as long as it
 * needs: the time runs out when nothing has moved for 30 seconds. With a
 * `timeout`, that is the longest one try may take. For a client, use
 * {@link withProgress}.
 *
 * To another origin, the browser first asks with an `OPTIONS` request, even
 * for a body it would send without asking otherwise.
 *
 * @example
 * ```ts
 * import { upload } from "@osofos/safefetch/upload";
 *
 * const sent = await upload("/api/photos/:id", {
 *   method: "PUT",
 *   params: { id: 1 },
 *   body: file,
 *   onUpload: ({ loaded }) => console.log(`${loaded} of ${file.size} bytes`),
 * });
 * ```
 */
export function upload<const Url extends string, const O extends GivenUpload, const S extends Schema<unknown>, const E extends ErrorSchemas>(
  url: (Url & Or<Sends<Url, O>, Url>) | URL,
  options: O & AnswerOptions<S, E> & ParamsOf<Url> & CheckedUpload<O, Url>,
): Promise<ResultOf<Full<O>>>;
export function upload(url: string | URL, { onUpload, ...options }: UploadOptions): Promise<Success<unknown> | Failure> {
  return send(url, { fetch: withProgress(onUpload), method: "POST", ...options } satisfies RequestOptions);
}

/**
 * What a client's request needs to say how far its body is: give it as
 * `fetch`. In a test, a client's `mockFetch()` answers in its place.
 *
 * The time runs out when nothing has moved for 30 seconds. If the client or
 * the request has a `timeout`, that is the longest one try may take.
 *
 * @example
 * ```ts
 * import { withProgress } from "@osofos/safefetch/upload";
 *
 * const sent = await api.post("/photos", {
 *   body: file,
 *   fetch: withProgress(({ loaded, total }) => show(loaded, total)),
 * });
 * ```
 */
export function withProgress(onUpload: (progress: Progress) => void): Carrier {
  return { carry: (sent) => carry(sent, onUpload), refuses };
}

/** Said, not left out in silence. */
function refuses({ body, options }: Pick<Carried, "body" | "options">): string | undefined {
  if (body === undefined) return "there is no body to say the progress of";
  if (body instanceof ReadableStream) return "a browser can't say how far a stream is: send a file or a form";
  if (typeof XMLHttpRequest === "undefined") return "only a browser's page or worker can say how far a body is";
  for (const [name, value] of Object.entries(options)) {
    if (name === "priority" || value === undefined || SAME[name] === value) continue;
    if (name === "credentials" && value !== "omit") continue;
    return `XMLHttpRequest, which sends this, can't do ${name}: ${JSON.stringify(value)}`;
  }
  return undefined;
}

function carry({ url, method, headers, body, signal, options, moved, bug }: Carried, onUpload: (progress: Progress) => void): Promise<Response> {
  return new Promise((resolve, reject) => {
    // oxlint-disable-next-line safefetch/no-raw-fetch -- this is what gives it typed failures
    const xhr = new XMLHttpRequest();
    const abort = (): void => xhr.abort();
    const done = (): void => signal.removeEventListener("abort", abort);
    const tell = (event: ProgressEvent): void => {
      moved();
      try {
        onUpload({ loaded: event.loaded, total: event.lengthComputable ? event.total : undefined });
      } catch (error) {
        bug(error);
        xhr.abort();
      }
    };
    xhr.upload.addEventListener("loadstart", tell);
    xhr.upload.addEventListener("progress", tell);
    xhr.addEventListener("progress", moved);
    xhr.addEventListener("load", () => {
      done();
      try {
        const received = new Headers();
        for (const line of xhr.getAllResponseHeaders().split("\r\n")) {
          const colon = line.indexOf(":");
          if (colon > 0) received.append(line.slice(0, colon), line.slice(colon + 1).trim());
        }
        resolve(Object.defineProperty(responseOf(xhr.status, received, xhr.response as ArrayBuffer), "url", { value: xhr.responseURL }));
      } catch (error) {
        reject(error);
      }
    });
    for (const [type, why] of [["error", "the upload broke off"], ["abort", "the upload was aborted"]] as const) {
      xhr.addEventListener(type, () => { done(); reject(new TypeError(why)); });
    }
    signal.addEventListener("abort", abort);
    try {
      xhr.open(method, url);
      xhr.responseType = "arraybuffer";
      xhr.withCredentials = "credentials" in options && options.credentials === "include";
      // A form's own Content-Type names its boundary: the browser sets it
      headers.forEach((value, name) => xhr.setRequestHeader(name, value));
      xhr.send(body as XMLHttpRequestBodyInit | undefined);
    } catch (error) {
      done();
      reject(error);
    }
  });
}
