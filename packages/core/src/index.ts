/**
 * `fetch()` where every way a request can fail is a typed value you have to
 * handle.
 *
 * @module
 */
export { safeFetch } from "./fetch.ts";
export { createClient } from "./client.ts";
export { basic, bearer, custom, secret } from "./auth.ts";
export type { Auth, AuthHeaders, AuthReason, AuthRequest, Secret, TokenAuth, TokenOptions, TokenSourceOptions } from "./auth.ts";
export type { CheckedClient, Client, ClientOptions, GivenClient, Merged, OpenStream, Send } from "./client.ts";
export { idempotencyKey, type IdempotencyKey } from "./retry.ts";
export type { AttemptInfo, Carried, Carrier, Fetcher, Hooks, Mock, MockControl, Progress } from "./hooks.ts";
export type { CheckedStream, EventSchemas, GivenNdjson, GivenSse, NdjsonOptions, SseMessage, SseOptions, StreamOf, StreamOptions } from "./stream-options.ts";
export type { ParamNames, ParamsOf } from "./path.ts";
export type { ServerHeader } from "./headers.ts";
export type { ParamValue, SearchValue } from "./url.ts";
export type { AnswerOptions, Checked, CheckedUrl, DataOf, ErrorSchemas, ErrorsOf, GivenOptions, KindsOf, ReadAs, RequestOptions, ResultOf, SendOptions, UnreadResponse } from "./options.ts";
export type { ErrorData, Failure, FailureKind, Handlers, RequestError, Result, Success } from "./result.ts";
export type {
  AbortedFailure, AllowInfo, AuthFailure, ChallengeInfo, FailureInfo, HttpFailure, InvalidData, InvalidReason, InvalidRequest, Issue, NetworkFailure, OtherHttpFailure,
  ParseFailure, ReadonlyHeaders, RetryInfo, SentRequest, TimeoutFailure,
} from "./errors.ts";
export type { BasicChallenge, BearerChallenge, Challenge, DigestChallenge, OtherChallenge } from "./challenge.ts";
export type { ClearHttp2Transport, Http1Transport, Http2Transport, Http3Transport, HttpVersion, Transport } from "./transport.ts";
export type { Duration } from "./duration.ts";
export type { BodylessMethod, HttpMethod, IdempotentMethod, SafeMethod } from "./method.ts";
export type { Schema, SchemaData, SchemaIssue, SchemaResult, StandardSchema } from "./schema.ts";
export {
  isClientError, isFailureStatus, isHttpStatus, isRedirect, isServerError, isSuccess, statusName, type ClientErrorStatus, type FailureClass,
  type FailureStatus, type HttpStatus, type InformationalStatus, type RedirectStatus, type ServerErrorStatus, type StatusClass, type StatusName,
  type SuccessStatus,
} from "./status.ts";
export type { RegisteredStatus } from "./tables/status.ts";
export type { AuthScheme } from "./tables/auth-schemes.ts";
export type { DeprecatedHeader, ForbiddenHeader, HeaderName, RequestHeader, ResponseOnlyHeader } from "./tables/headers.ts";
