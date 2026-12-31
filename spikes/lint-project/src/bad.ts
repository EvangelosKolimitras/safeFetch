import { safeFetch, createClient } from "safefetch";
import { api as shared } from "./api";
const api = createClient({});
export async function f() {
  await api.post("/a");                                   // BAD
  const r = await api.get("/a"); if (r.ok) console.log(r.data); // BAD
  const q = await safeFetch("/a"); if (!q.ok) return;     // BAD
  const { data } = await api.get("/a");                   // BAD
  const [a, b] = await Promise.all([api.get("/a"), api.get("/b")]); // BAD
  if (!a.ok) a.match({}); if (b.ok) console.log(b.data, data);
  for await (const item of api.sse("/s")) { if (item.ok) console.log(item.data); } // BAD
  const s = await shared.get("/a"); if (s.ok) console.log(s.data); // BAD
  await fetch("/x");                                      // BAD
  new XMLHttpRequest(); window.fetch("/y");               // BAD BAD
  api.get("/z");                                          // BAD
}
