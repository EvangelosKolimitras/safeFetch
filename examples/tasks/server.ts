/** The server: tasks in memory, a login without a password, and all the ways to let a client down. */
import page from "./index.html";

interface Task { readonly id: number; readonly title: string; readonly isDone: boolean }

/** A token is good for this long, so you see it being refreshed. */
const TOKEN_LASTS = 20_000;

export function startServer(port: number = Number(process.env["PORT"] ?? 3000)): Bun.Server<undefined> {
  let tasks: readonly Task[] = [{ id: 1, title: "Handle every failure", isDone: true }, { id: 2, title: "Open this page in a second window", isDone: false }];
  let nextId = 3;
  const sessions = new Set<string>(), tokens = new Map<string, { readonly session: string; readonly until: number }>();
  const added = new Map<string, Task>();
  const watchers = new Set<() => void>();

  const problem = (status: number, data: unknown = {}, headers: Readonly<Record<string, string>> = {}): Response => Response.json(data, { status, headers });
  const tokenFor = (session: string): { readonly token: string } => {
    const token = crypto.randomUUID();
    tokens.set(token, { session, until: Date.now() + TOKEN_LASTS });
    return { token };
  };
  const sessionOf = (request: Request): string => /(?:^|; )session=([\w-]+)/.exec(request.headers.get("Cookie") ?? "")?.[1] ?? "";
  const change = (next: readonly Task[]): void => {
    tasks = next;
    for (const tell of watchers) tell();
  };
  /** Only for those who are logged in. */
  const asUser = <R extends Request>(answer: (request: R) => Response | Promise<Response>) => (request: R): Response | Promise<Response> => {
    const known = tokens.get(request.headers.get("Authorization")?.replace("Bearer ", "") ?? "");
    return known !== undefined && known.until > Date.now() && sessions.has(known.session) ? answer(request) : problem(401, {}, { "WWW-Authenticate": "Bearer" });
  };
  const bodyOf = async (request: Request): Promise<Readonly<Record<string, unknown>>> => {
    const body: unknown = await request.json().catch(() => undefined);
    return typeof body === "object" && body !== null ? { ...body } : {};
  };

  const troubles: Readonly<Record<string, () => Response | Promise<Response>>> = {
    offline: () => new Response(new ReadableStream({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode("["));
        await Bun.sleep(50);
        controller.error();
      },
    })),
    slow: () => new Promise<Response>(() => undefined),
    busy: () => problem(503, {}, { "Retry-After": "1" }),
    html: () => new Response("<!doctype html><title>Welcome to our Wi-Fi</title>", { headers: { "Content-Type": "text/html" } }),
    shape: () => Response.json([{ id: "1", title: "Handle every failure", isDone: true }]),
  };

  return Bun.serve({
    port,
    // Quiet about the connections it breaks on purpose
    error: () => problem(500),
    routes: {
      "/": page,
      "/api/login": { POST: async (request) => {
        const { name } = await bodyOf(request);
        if (typeof name !== "string" || name.trim() === "") return problem(422, { title: "Say who you are" });
        const session = crypto.randomUUID();
        sessions.add(session);
        return Response.json(tokenFor(session), { headers: { "Set-Cookie": `session=${session}; HttpOnly; SameSite=Strict; Path=/api` } });
      } },
      "/api/refresh": { POST: (request) => (sessions.has(sessionOf(request)) ? Response.json(tokenFor(sessionOf(request))) : problem(401)) },
      "/api/logout": { POST: (request) => {
        sessions.delete(sessionOf(request));
        return new Response(null, { status: 204, headers: { "Set-Cookie": "session=; Max-Age=0; Path=/api" } });
      } },
      "/api/tasks": {
        GET: asUser((request) => troubles[request.headers.get("X-Trouble") ?? ""]?.() ?? Response.json(tasks)),
        POST: asUser(async (request) => {
          const { title } = await bodyOf(request);
          if (typeof title !== "string" || title.trim() === "") return problem(422, { title: "Say what there is to do" });
          if (tasks.some((task) => task.title === title)) return problem(422, { title: "This is on the list already" });
          const key = request.headers.get("Idempotency-Key") ?? crypto.randomUUID();
          const task = added.get(key) ?? { id: nextId++, title, isDone: false };
          if (!added.has(key)) change([...tasks, task]);
          added.set(key, task);
          return Response.json(task, { status: 201 });
        }),
      },
      "/api/tasks/:id": {
        GET: asUser<Bun.BunRequest<"/api/tasks/:id">>(({ params }) => {
          const task = tasks.find((one) => one.id === Number(params.id));
          return task === undefined ? problem(404) : Response.json(task);
        }),
        PATCH: asUser<Bun.BunRequest<"/api/tasks/:id">>(async (request) => {
          const { isDone } = await bodyOf(request);
          const task = tasks.find((one) => one.id === Number(request.params.id));
          if (task === undefined) return problem(404);
          if (typeof isDone !== "boolean") return problem(422, { title: "isDone is true or false" });
          const next = { ...task, isDone };
          change(tasks.map((one) => (one === task ? next : one)));
          return Response.json(next);
        }),
        DELETE: asUser<Bun.BunRequest<"/api/tasks/:id">>(({ params }) => {
          if (!tasks.some((one) => one.id === Number(params.id))) return problem(404);
          change(tasks.filter((one) => one.id !== Number(params.id)));
          return new Response(null, { status: 204 });
        }),
      },
      "/api/changes": { GET: asUser((request) => {
        let stop = (): void => undefined;
        return new Response(new ReadableStream({
          start(controller) {
            const tell = (): void => controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(tasks)}\n\n`));
            // A comment now and then, or something on the way takes the connection for dead
            const beat = setInterval(() => controller.enqueue(new TextEncoder().encode(":\n\n")), 5000);
            stop = () => {
              clearInterval(beat);
              watchers.delete(tell);
            };
            request.signal.addEventListener("abort", stop);
            watchers.add(tell);
            tell();
          },
          cancel: () => stop(),
        }), { headers: { "Content-Type": "text/event-stream" } });
      }) },
      "/api/*": () => problem(404),
    },
  });
}

if (import.meta.main) console.log(`Open ${startServer().url}`);
