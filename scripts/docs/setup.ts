/** What the samples in the docs use without saying where it comes from: `samples.ts` adds an import for each such name. */
import { createClient, type RequestError, type Result } from "@osofos/safefetch";
import { array, number, object, string, type Infer } from "@osofos/safefetch/check";
import { endpoint, inputOf } from "@osofos/safefetch/endpoint";
import { mockFetch } from "@osofos/safefetch/testing";

export const User = object({ id: number, name: string });
export type User = Infer<typeof User>;
export const Row = User;
export const Invalid = object({ fields: array(string) });
export const Price = object({ amount: number });
export const Halt = object({ reason: string });
export const api = createClient({ baseUrl: "/api", errors: { 422: Invalid } });
export const mock = mockFetch();
export const getUser = endpoint("GET /users/:id", { schema: User });
export const createUser = endpoint("POST /users", { input: inputOf<{ readonly json: { readonly name: string } }>(), schema: User, errors: { 422: Invalid } });
export const remove = (id: number): Promise<Result<unknown>> => api.delete("/users/:id", { params: { id } });

export declare const user: User, person: User;
export declare const order: { readonly id: number };
export declare const payment: { readonly amount: number };
export declare const ids: readonly number[];
export declare const key: string, password: string, name: string, text: string, question: string, address: string;
export declare const file: File;
export declare const bar: { value: number };

export declare function messageFor(error: RequestError): string;
export declare function report(problem: string): void;
export declare function show(...what: readonly unknown[]): void;
export declare function add(row: unknown): void;
export declare function showUsers(users: readonly User[]): void;
export declare function showProblem(message: string): void;
export declare function showFieldErrors(fields: readonly string[]): string;
export declare function showOffline(): void;
export declare function showHalted(reason: string): void;
export declare function openFolder(id: string): void;
export declare function notFound(): void;
