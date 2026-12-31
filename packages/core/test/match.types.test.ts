/** What each handler of `match()` gets, and which calls don't compile. */
import { expect, test } from "bun:test";
import type { Failure, FailureStatus, HttpFailure, NetworkFailure, ParseFailure, RequestError, TimeoutFailure } from "../src/index.ts";
import { assertType, typeOnly, type Equal } from "./helpers.ts";

interface Invalid { readonly fields: readonly string[] }
declare const failed: Failure<{ 422: Invalid }, "http" | "network" | "timeout" | "parse">;
declare const small: Failure<{}, "network" | "timeout">;
const one = (): number => 1;

test("every failure by kind", () => {
  typeOnly(() => {
    const all = failed.match({
      http: (e) => { assertType<Equal<typeof e, Extract<RequestError<{ 422: Invalid }>, { kind: "http" }>>>(true); return 1; },
      network: () => "a",
      timeout: () => "b",
      parse: (e) => e.text,
    });
    assertType<Equal<typeof all, string | number>>(true);
  });
  expect(true).toBe(true);
});

test("the most specific handler takes its share, and the rest get what is left", () => {
  typeOnly(() => {
    failed.match({
      404: (e) => assertType<Equal<typeof e, HttpFailure<404>>>(true),
      422: (e) => assertType<Equal<typeof e.data, Invalid>>(true),
      "5xx": (e) => {
        assertType<Equal<typeof e.class, "5xx">>(true);
        assertType<Equal<Extract<typeof e, { status: 503 }>["retryAfter"], number | undefined>>(true);
      },
      "4xx": (e) => {
        assertType<Equal<typeof e.class, "4xx">>(true);
        // @ts-expect-error the handler for 404 has it
        if (e.status === 404) return;
        // An unknown 4xx comes here too
        if (e.status === "other") assertType<Equal<typeof e.code, number>>(true);
      },
      http: (e) => assertType<Equal<typeof e.class, "3xx" | "other">>(true),
      _: (e) => assertType<Equal<typeof e, NetworkFailure | TimeoutFailure | ParseFailure>>(true),
    });
    small.match({ network: one, _: (e) => assertType<Equal<typeof e, TimeoutFailure>>(true) });
  });
});

test("what is missing, impossible or dead doesn't compile", () => {
  typeOnly(() => {
    // @ts-expect-error parse is missing
    failed.match({ http: one, network: one, timeout: one });
    // @ts-expect-error the other statuses are missing
    failed.match({ 404: one, network: one, timeout: one, parse: one });
    // @ts-expect-error an unknown class like 999's is missing
    failed.match({ "3xx": one, "4xx": one, "5xx": one, network: one, timeout: one, parse: one });
    // @ts-expect-error nothing can abort it
    failed.match({ aborted: one, _: one });
    // @ts-expect-error nobody uses 441
    failed.match({ 441: one, _: one });
    // @ts-expect-error nginx never sends 444
    failed.match({ 444: one, _: one });
    // @ts-expect-error 200 isn't a failure
    failed.match({ 200: one, _: one });
    // @ts-expect-error nothing is left for _
    failed.match({ http: one, network: one, timeout: one, parse: one, _: one });
    // @ts-expect-error a 404 doesn't say when to try again
    failed.match({ 404: (e) => e.retryAfter, _: one });
    // @ts-expect-error nothing was declared for 409
    failed.match({ 409: (e) => e.data, _: one });
    // @ts-expect-error it never gets an answer
    small.match({ 404: one, _: one });
    // @ts-expect-error not every failure has it
    failed.match({ 404: (e) => e.name, _: (e) => e.offline });
    // @ts-expect-error nothing is handled
    failed.match({});
  });
});

test("every status an answer can fail with has a handler of its own", () => {
  typeOnly(() => {
    const count: Record<FailureStatus, () => number> = {} as Record<FailureStatus, () => number>;
    failed.match({ ...count, _: one });
  });
});

test("any failure is a Failure, and nothing passes for one it isn't", () => {
  typeOnly(() => {
    const takesAny = (_: Failure): void => {};
    takesAny(failed);
    takesAny(small);
    const declared: Failure<{ 422: Invalid }> = failed;
    const fewer: Failure<{}, "network" | "timeout" | "parse"> = small;
    // @ts-expect-error it may fail in more ways than these
    const more: Failure<{}, "network"> = small;
    // @ts-expect-error nobody declared 409
    const undeclared: Failure<{ 409: string }> = failed;
    // @ts-expect-error 422 is declared as something else
    const other: Failure<{ 422: string }> = failed;
    // @ts-expect-error any failure may have no data at all
    const wide: Failure<{ 422: Invalid }> = {} as Failure;
    return [declared, fewer, more, undeclared, other, wide];
  });
});
