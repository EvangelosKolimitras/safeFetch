/** Everything this app asks its server, and what the answers are. */
import { bearer, createClient, idempotencyKey, safeFetch, type Fetcher, type Hooks } from "@osofos/safefetch";
import { array, boolean, brand, number, object, string, type Infer } from "@osofos/safefetch/check";

export const Task = object({ id: brand(number, "TaskId"), title: string, isDone: boolean });
export type Task = Infer<typeof Task>;

const Session = object({ token: string });
const Invalid = object({ title: string });

/** What the server can be asked to do wrong. */
export type Trouble = "offline" | "slow" | "busy" | "html" | "shape";

export interface ApiOptions extends Pick<Hooks, "onRetry" | "onError"> {
  /** Where the server is, when it isn't where the page comes from: in tests. */
  readonly origin?: string;
  /** What sends the requests, in tests. */
  readonly fetch?: Fetcher;
}

// Not annotated: the type says which failures each request can have
export function createApi({ origin = "", fetch: sender = fetch, ...hooks }: ApiOptions = {}) {
  const baseUrl = `${origin}/api`;
  const auth = bearer({
    // Not the client below: its requests wait for this one
    refresh: async () => {
      const session = await safeFetch(`${baseUrl}/refresh`, { method: "POST", schema: Session, fetch: sender });
      return session.ok ? session.data.token : session;
    },
  });
  const client = createClient({ baseUrl, auth, timeout: "5s", fetch: sender, ...hooks });

  return {
    async logIn(name: string) {
      const session = await client.post("/login", { json: { name }, schema: Session, auth: false });
      if (session.ok) auth.set(session.data.token);
      return session;
    },
    async logOut() {
      const done = await client.post("/logout", { as: "none", auth: false });
      if (done.ok) auth.clear();
      return done;
    },
    load: ({ signal, trouble }: { readonly signal: AbortSignal; readonly trouble?: Trouble | undefined }) =>
      client.get("/tasks", {
        schema: array(Task), signal, timeout: "2s",
        headers: trouble === undefined ? {} : { "X-Trouble": trouble },
      }),
    find: (id: string) => client.get("/tasks/:id", { params: { id }, schema: Task }),
    /** Sent again when no answer comes. The key keeps the server from adding it twice. */
    add: (title: string) => client.post("/tasks", { json: { title }, schema: Task, errors: { 422: Invalid }, retry: 2, idempotencyKey: idempotencyKey() }),
    change: (id: Task["id"], isDone: boolean) => client.patch("/tasks/:id", { params: { id }, json: { isDone }, schema: Task }),
    remove: (id: Task["id"]) => client.delete("/tasks/:id", { params: { id }, as: "none" }),
    /** All tasks, each time one changes: in another window, too. */
    watch: (signal: AbortSignal) => client.sse("/changes", { schema: array(Task), signal }),
  };
}
export type Api = ReturnType<typeof createApi>;
