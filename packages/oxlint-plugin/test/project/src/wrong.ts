import { safeFetch, type Client, type RequestError } from "@osofos/safefetch";
import { withProgress, upload } from "@osofos/safefetch/upload";
import { api, findUser, loadUser, User } from "@/api";
import { api as same } from "./api.ts";

declare function show(text: string): void;
declare const button: HTMLButtonElement;

export async function mistakes(ids: readonly number[], client: Client) {
  await api.post("/users", { json: { name: "Ada" } }); // ✗ safefetch/must-handle
  const user = await loadUser(1); // ✗ safefetch/must-handle
  if (user.ok) show(user.data.name);
  const same1 = await same.get("/users", { schema: User }); // ✗ safefetch/must-handle
  show(same1.ok ? same1.data.name : "nobody");
  await Promise.all(ids.map((id) => api.delete("/users/:id", { params: { id } }))); // ✗ safefetch/must-handle
  if ((await safeFetch("/up", { method: "HEAD" })).ok) show("up"); // ✗ safefetch/must-handle
  client.get("/users").then((found) => { // ✗ safefetch/must-handle typescript/no-floating-promises
    if (found.ok) show("found");
  });
  button.addEventListener("click", () => api.post("/clicks", { json: {} })); // ✗ safefetch/must-handle
  await fetch("/raw"); // ✗ safefetch/no-raw-fetch
  for await (const change of api.sse("/changes", { schema: User })) { // ✗ safefetch/must-handle
    if (change.ok) show(change.data.name);
  }
  await upload("/photos", { body: new Blob(), onUpload: ({ loaded }) => show(String(loaded)) }); // ✗ safefetch/must-handle
  await api.post("/photos", { body: new Blob(), fetch: withProgress(() => {}) }); // ✗ safefetch/must-handle
  const found = await findUser(api, { params: { id: 1 } }); // ✗ safefetch/must-handle
  if (found.ok) show(found.data.name);
  loadUser(2); // ✗ safefetch/must-handle typescript/no-floating-promises
}

export function forgotten(error: RequestError): string {
  switch (error.kind) { // ✗ typescript/switch-exhaustiveness-check
    case "network": return "offline";
    case "timeout": return "slow";
  }
  return "";
}
