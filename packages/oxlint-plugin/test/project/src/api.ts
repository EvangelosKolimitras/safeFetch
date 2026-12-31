import { createClient } from "safefetch";
import { array, number, object, string } from "safefetch/check";
import { endpoint } from "safefetch/endpoint";

export const User = object({ id: number, name: string });
export const api = createClient({ baseUrl: "https://api.example.com/v1", errors: { 422: object({ fields: array(string) }) } });
export const loadUser = (id: number) => api.get("/users/:id", { params: { id }, schema: User });
export const findUser = /*#__PURE__*/ endpoint("GET /users/:id", { schema: User });
