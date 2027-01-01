// Written by @osofos/safefetch-openapi from shop.yaml. Don't edit it: your changes would be lost.

/**
 * Requests of Shop 2.0, for a client from `createClient()`.
 *
 * Its `baseUrl`: https://eu.shop.test/v2
 */
import * as c from "@osofos/safefetch/check";
import { endpoint, inputOf } from "@osofos/safefetch/endpoint";

/** What someone may do */
export type Role = "admin" | "member" | (string & {});

export interface Problem { readonly title: string; readonly fields?: readonly string[] }
export const Problem: c.Check<Problem> = /*#__PURE__*/ (() => c.object({ title: c.string, fields: c.optional(c.array(c.string)) }))();

export type UserId = c.Branded<string, "UserId">;
export const UserId: c.Check<UserId> = /*#__PURE__*/ c.brand(c.string, "UserId");

export const Role: c.Check<Role> = c.string;

export interface User {
  readonly id: UserId;
  /** As they write it: {@link x} *\/ */
  readonly name: string;
  readonly role: Role;
  readonly boss?: User | null;
  readonly settings?: { readonly theme?: "dark" | "light"; readonly [key: string]: boolean | "dark" | "light" | undefined };
  /** @deprecated */
  readonly old?: string;
}
export const User: c.Check<User> = /*#__PURE__*/ (() => c.object({
  id: UserId,
  name: c.string,
  role: Role,
  boss: c.optional(c.nullable(c.lazy(() => User))),
  settings: c.optional(c.object({ theme: c.optional(c.literal("dark", "light")) }, c.boolean)),
  old: c.optional(c.string),
}))();

export type ListUsersResponse = readonly User[];
export const ListUsersResponse: c.Check<ListUsersResponse> = /*#__PURE__*/ c.array(User);

export interface UserInput {
  /** As they write it: {@link x} *\/ */
  readonly name: string;
  readonly password?: string;
  readonly role: Role;
  readonly boss?: UserInput | null;
  readonly settings?: { readonly theme?: "dark" | "light"; readonly [key: string]: boolean | "dark" | "light" | undefined };
  /** @deprecated */
  readonly old?: string;
}

export interface CreateUserError409 { readonly by: UserId }
export const CreateUserError409: c.Check<CreateUserError409> = /*#__PURE__*/ c.object({ by: UserId });

export type GetUserResponse = User | undefined;
export const GetUserResponse: c.Check<GetUserResponse> = /*#__PURE__*/ c.optional(User);

export interface ChangeUserBody { readonly name?: string | null }

export interface SetPhotoBody { readonly url: string }

export interface SetPhotoForm { readonly photo: Blob; readonly alt?: string; readonly crop?: { readonly x?: number } }

export interface SearchForm { readonly q?: string; readonly price?: { readonly lt?: number } }

export interface Book { readonly title: string; readonly kind: string; readonly pages: number }
export const Book: c.Check<Book> = /*#__PURE__*/ c.object({ title: c.string, kind: c.string, pages: c.number });

export interface Bundle { readonly kind: "Bundle"; readonly items: readonly (Book | Bundle)[] }
export const Bundle: c.Check<Bundle> = /*#__PURE__*/ (() => c.object({ kind: c.literal("Bundle"), items: c.array(c.union(Book, c.lazy(() => Bundle))) }))();

export interface Record { readonly minutes?: number; readonly title: string; readonly kind: string }

export type SearchResponse = readonly ((Book & { readonly kind: "book" | "ebook" }) | (Record & { readonly kind: "record" }) | Bundle)[];
export const SearchResponse: c.Check<SearchResponse> = /*#__PURE__*/ (() => c.array(c.union(c.object({ title: c.string, kind: c.literal("book", "ebook"), pages: c.number }), c.object({ minutes: c.optional(c.number), title: c.string, kind: c.literal("record") }), Bundle)))();

/**
 * Find users
 *
 * `GET /users`
 */
export const listUsers = /*#__PURE__*/ endpoint("GET /users", {
  input: /*#__PURE__*/ inputOf<{
    readonly search?: {
      /** How many to answer with */
      readonly limit?: number | undefined;
      readonly role?: Role | undefined;
      readonly ids?: readonly number[] | undefined;
      readonly tag?: readonly string[] | undefined;
      readonly created?: { readonly from?: string; readonly to?: string } | undefined;
      readonly filter?: { readonly name: string } | undefined;
      readonly cursor?: string | undefined;
      readonly size?: number | undefined;
    };
  }>(),
  search: { ids: "comma", created: "brackets", filter: "json" },
  schema: ListUsersResponse,
  errors: { "4xx": Problem, "5xx": Problem },
});

/** `POST /users` */
export const createUser = /*#__PURE__*/ endpoint("POST /users", {
  input: /*#__PURE__*/ inputOf<{ readonly headers: { readonly "X-Source": "web" | "app" }; readonly json: UserInput }>(),
  schema: User,
  errors: { 409: CreateUserError409, 422: Problem, "4xx": Problem },
});

/** `GET /users/{id}` */
export const getUser = /*#__PURE__*/ endpoint("GET /users/:id", {
  input: /*#__PURE__*/ inputOf<{
    readonly params: {
      /** Whose */
      readonly id: UserId;
    };
  }>(),
  schema: GetUserResponse,
});

/** `DELETE /users/{id}` */
export const deleteUsersById = /*#__PURE__*/ endpoint("DELETE /users/:id", {
  input: /*#__PURE__*/ inputOf<{
    readonly params: {
      /** Whose */
      readonly id: UserId;
    };
  }>(),
  as: "none",
});

/** `HEAD /users/{id}` */
export const hasUser = /*#__PURE__*/ endpoint("HEAD /users/:id", {
  input: /*#__PURE__*/ inputOf<{
    readonly params: {
      /** Whose */
      readonly id: UserId;
    };
  }>(),
});

/**
 * Changes what is given.
 * *\/ export const hacked = 1; /*
 * \@ts-ignore
 *
 * `PATCH /users/{id}`
 * @deprecated
 */
export const changeUser = /*#__PURE__*/ endpoint("PATCH /users/:id", {
  input: /*#__PURE__*/ inputOf<{
    readonly params: {
      /** Whose */
      readonly id: UserId;
    };
    readonly json?: ChangeUserBody;
  }>(),
  headers: { "Content-Type": "application/merge-patch+json" },
  as: "none",
});

/** `PUT /users/{id}/photo` */
export const setPhoto = /*#__PURE__*/ endpoint("PUT /users/:id/photo", {
  input: /*#__PURE__*/ inputOf<{ readonly params: { readonly id: string } } & ({ readonly json: SetPhotoBody; readonly form?: never } | { readonly form: SetPhotoForm; readonly json?: never })>(),
  form: "multipart",
  as: "text",
});

/** `POST /search` */
export const search = /*#__PURE__*/ endpoint("POST /search", {
  input: /*#__PURE__*/ inputOf<{ readonly form?: SearchForm }>(),
  form: "brackets",
  schema: SearchResponse,
});

/** `GET /files/{name}.{format}` */
export const getFile = /*#__PURE__*/ endpoint("GET https://files.shop.test/files/:name.format", {
  input: /*#__PURE__*/ inputOf<{ readonly params: { readonly "name.format": `${string}.${"png" | "pdf"}` } }>(),
  headers: { Accept: "image/png, application/pdf" },
  as: "blob",
});

/** `GET /events` */
export const events = /*#__PURE__*/ endpoint("GET /events", { as: "response" });
