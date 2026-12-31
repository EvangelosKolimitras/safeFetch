/** A `Response` with any status: servers send some that `new Response()` refuses. */
export function responseOf(code: number, headers: HeadersInit, body: BodyInit | null): Response {
  if (code === 204 || code === 205 || code === 304) return new Response(null, { status: code, headers });
  if (code >= 200 && code <= 599) return new Response(body, { status: code, headers });
  return Object.defineProperties(new Response(body, { headers }), { status: { value: code }, ok: { value: false } });
}
