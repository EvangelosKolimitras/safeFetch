import { type RequestError } from "@osofos/safefetch";
import { api, findUser, loadUser } from "@/api";

declare function show(text: string): void;

export async function handled(ids: readonly number[]) {
  const user = await loadUser(1);
  if (!user.ok) {
    return user.match({
      404: () => "No such user",
      422: (e) => e.data.fields.join(", "),
      network: (e) => (e.offline ? "You are offline" : "Can't reach the server"),
      _: (e) => e.message,
    });
  }
  const gone = await Promise.all(ids.map((id) => api.delete("/users/:id", { params: { id } })));
  for (const one of gone) if (!one.ok) show(one.error.message);

  const saved = await api.post("/users", { json: { name: "Ada" } });
  // Ignored on purpose, for everybody to see
  if (!saved.ok) saved.match({ _: () => undefined });
  for await (const change of api.sse("/changes", { until: "done" })) {
    if (!change.ok) return change.error.message;
  }
  const found = await findUser(api, { params: { id: 1 }, signal: AbortSignal.timeout(100) });
  if (!found.ok) return found.match({ 404: () => findUser.route, _: (e) => e.message });
  return user.data.name;
}

export function told(error: RequestError): string {
  switch (error.kind) {
    case "network": return "offline";
    default: return error.message;
  }
}
