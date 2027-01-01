// Read by the rules as text: never run, never type-checked with the tests
import { createClient, safeFetch as send } from "@osofos/safefetch";
import { endpoint, inputOf } from "@osofos/safefetch/endpoint";

/* export const commented = createClient({}); */
export const api = createClient({ baseUrl: "https://api.example.com" }); // createClient
export const cache = new Map<string, string>();
const hidden = createClient({ baseUrl: "/hidden" });
export { hidden as shown };
export { send };

export const getUser = (id: number) => api.get("/users/:id", { params: { id } });
export const getName = (id: number) => api.get("/users/:id", { params: { id } }).then((user) => (user.ok ? user.data : user.error.message));
export async function saveUser(name: string): Promise<unknown> {
  return await api.post("/users", { json: { name, note: ") // not the end" } });
}
/** As `@osofos/safefetch-openapi` writes it. */
export const findUsers = /*#__PURE__*/ endpoint("GET /users", { input: /*#__PURE__*/ inputOf<{ readonly search: { readonly q: string } }>() });
export const count = () => cache.size;
export default hidden;
