import { safeFetch, createClient } from "safefetch";
const api = createClient({});
export const one = () => api.get("/a");
export async function g(fetch: (u: string) => string, map: Map<string, string>) {
  const r = await api.get("/a"); if (!r.ok) return r.match({ _: () => 1 });
  const q = await safeFetch("/a"); if (!q.ok) { console.error(q.error); return 0; }
  const s = await api.get("/b"); if (!s.ok) return s;
  const [a, b] = await Promise.all([api.get("/a"), api.get("/b")]);
  if (!a.ok) return a.error; if (!b.ok) return b.match({});
  for await (const item of api.ndjson("/s")) { if (!item.ok) return item.match({}); }
  map.get("a"); fetch("local");
  return r.data;
}
