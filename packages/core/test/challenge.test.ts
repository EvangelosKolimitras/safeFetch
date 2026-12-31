import { expect, test } from "bun:test";
import { parseChallenges } from "../src/challenge.ts";

test.each([
  ["Basic", [{ scheme: "Basic", realm: undefined, params: {} }]],
  ['basic realm="a \\"b\\", c", charset="UTF-8"', [{ scheme: "Basic", realm: 'a "b", c', charset: "UTF-8" }]],
  ['Bearer error="invalid_token", error_description="too old", scope="a b"', [{ scheme: "Bearer", error: "invalid_token", errorDescription: "too old", scope: "a b" }]],
  ['Digest realm="r", nonce="n", qop="auth, auth-int", algorithm=SHA-256, stale=TRUE', [{ scheme: "Digest", nonce: "n", qop: ["auth", "auth-int"], algorithm: "SHA-256", stale: true }]],
  ["Negotiate YWJj==", [{ scheme: "Negotiate", token: "YWJj==" }]],
  // RFC 9110's own example: commas between challenges and between parameters
  ['Newauth realm="apps", type=1, title="Login to \\"apps\\"", Basic realm="simple"', [{ scheme: "other", name: "Newauth", realm: "apps", params: { type: "1" } }, { scheme: "Basic", realm: "simple" }]],
  ["Negotiate, Basic realm=a", [{ scheme: "Negotiate", token: undefined }, { scheme: "Basic", realm: "a" }]],
  ["", []],
  ['Basic realm="open', [{ scheme: "Basic", realm: undefined }]],
])("%s", (header, expected) => {
  const parsed = parseChallenges(header);
  expect(parsed.slice(0, expected.length)).toMatchObject(expected);
  if (!header.endsWith("open")) expect(parsed).toHaveLength(expected.length);
});

test("a long header takes no long time", () => {
  const start = performance.now();
  parseChallenges(`Basic ${"a".repeat(50_000)}!`);
  parseChallenges(`Basic a="${"\\a".repeat(50_000)}`);
  parseChallenges(" ,".repeat(50_000));
  expect(performance.now() - start).toBeLessThan(500);
});
