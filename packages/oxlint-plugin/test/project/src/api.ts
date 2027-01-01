import { createClient } from "@osofos/safefetch";
import { array, number, object, string } from "@osofos/safefetch/check";
import { endpoint } from "@osofos/safefetch/endpoint";

export const User = object({ id: number, name: string });
export const api = createClient({ baseUrl: "https://api.example.com/v1", errors: { 422: object({ fields: array(string) }) } });
export const loadUser = (id: number) => api.get("/users/:id", { params: { id }, schema: User });
export const findUser = /*#__PURE__*/ endpoint("GET /users/:id", { schema: User });
