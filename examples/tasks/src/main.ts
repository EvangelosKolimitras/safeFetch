/** The page. Everything that can go wrong is handled where it is asked for. */
import { createApi, type Task, type Trouble } from "./api.ts";
import { messageFor } from "./messages.ts";

function find<T extends Element>(selector: string, kind: new () => T): T {
  const found = document.querySelector(selector);
  if (!(found instanceof kind)) throw new Error(`There is no ${selector}`);
  return found;
}
const status = find("#status", HTMLElement), app = find("#app", HTMLElement), list = find("#tasks", HTMLElement), log = find("#log", HTMLElement), troubles = find("#troubles", HTMLElement);
const login = find("#login", HTMLFormElement), adding = find("#add", HTMLFormElement);

function textOf(form: HTMLFormElement, name: string): string {
  const value = new FormData(form).get(name);
  return typeof value === "string" ? value : "";
}
const say = (text: string): void => { status.textContent = text; };
function write(kind: string, text: string): void {
  const line = document.createElement("li"), code = document.createElement("code");
  code.textContent = kind;
  line.append(code, ` ${text}`);
  log.prepend(line);
}

const api = createApi({
  onRetry: ({ attempt, why }) => write("retry", `after try ${attempt}: ${why}`),
  // Every failure comes by here, handled or not: the place for a log, and for what is the same everywhere
  onError: (error) => {
    write(error.kind, error.message);
    if (error.kind === "auth") showLogin();
  },
});

// Logging in

let watching = new AbortController();

function showLogin(): void {
  watching.abort();
  app.hidden = true;
  login.hidden = false;
}

async function start(): Promise<void> {
  if (!await load()) return;
  login.hidden = true;
  app.hidden = false;
  watching.abort();
  watching = new AbortController();
  void watch(watching.signal);
}

login.addEventListener("submit", (event) => {
  event.preventDefault();
  void (async () => {
    const session = await api.logIn(textOf(login, "name"));
    if (!session.ok) return say(messageFor(session.error));
    await start();
  })();
});

find("#logout", HTMLButtonElement).addEventListener("click", () => void (async () => {
  const done = await api.logOut();
  if (!done.ok) return say(messageFor(done.error));
  showLogin();
  say("");
})());

// The tasks

let loading = new AbortController();

async function load(trouble?: Trouble): Promise<boolean> {
  // Only the last one counts
  loading.abort();
  loading = new AbortController();
  say("Loading…");
  const tasks = await api.load({ signal: loading.signal, trouble });
  if (tasks.ok) {
    showTasks(tasks.data);
    say("");
    return true;
  }
  tasks.match({
    // Another one took its place, or "Stop" was clicked
    aborted: (e) => { if (e.reason === "stop") say("Stopped"); },
    503: (e) => say(`The server is busy. Try again in ${Math.ceil((e.retryAfter ?? 5000) / 1000)} s`),
    parse: (e) => say(`Something else answered, with ${e.contentType}. Do you have to log in to this network?`),
    "invalid-data": (e) => say(`This page needs an update: ${e.issues.map((issue) => issue.path.join(".")).join(", ")} isn't what it was`),
    _: (e) => say(messageFor(e)),
  });
  return false;
}

async function watch(signal: AbortSignal): Promise<void> {
  for await (const change of api.watch(signal)) {
    if (change.ok) showTasks(change.data);
    else change.match({ aborted: () => undefined, _: () => say("You won't see what others change until you reload") });
  }
}

function showTasks(tasks: readonly Task[]): void {
  list.replaceChildren(...tasks.map((task) => {
    const item = document.createElement("li"), label = document.createElement("label"), box = document.createElement("input"), title = document.createElement("span"), remove = document.createElement("button");
    box.type = "checkbox";
    box.checked = task.isDone;
    title.textContent = task.title;
    label.append(box, " ", title);
    remove.textContent = "Delete";
    remove.setAttribute("aria-label", `Delete ${task.title}`);
    box.addEventListener("change", () => void after(api.change(task.id, box.checked)));
    remove.addEventListener("click", () => void after(api.remove(task.id)));
    item.append(label, remove);
    return item;
  }));
}

/** What a click on one task comes to. */
async function after(sent: ReturnType<typeof api.change> | ReturnType<typeof api.remove>): Promise<void> {
  const done = await sent;
  if (done.ok) return say("");
  say(done.match({ 404: () => "Somebody deleted this task already", _: (e) => messageFor(e) }));
  if (done.error.kind !== "auth") await load();
}

adding.addEventListener("submit", (event) => {
  event.preventDefault();
  void (async () => {
    const task = await api.add(textOf(adding, "title"));
    if (task.ok) {
      adding.reset();
      return say("");
    }
    say(task.match({ 422: (e) => e.data.title, _: (e) => messageFor(e) }));
  })();
});

// Trouble

const causes: Readonly<Record<string, () => unknown>> = {
  "Break the connection": () => load("offline"),
  "Never answer": () => load("slow"),
  "Never answer, and stop": () => {
    void load("slow");
    setTimeout(() => loading.abort("stop"), 300);
  },
  "Be too busy": () => load("busy"),
  "Answer with a web page": () => load("html"),
  "Change the data": () => load("shape"),
  "End the session": async () => {
    const done = await api.logOut();
    if (done.ok) await load();
    else say(messageFor(done.error));
  },
  "Ask for the task “..”": async () => {
    const task = await api.find("..");
    if (!task.ok) say(task.match({ "invalid-request": (e) => `This isn't a task's id (${e.reason})`, _: (e) => messageFor(e) }));
  },
};
for (const [name, cause] of Object.entries(causes)) {
  const button = document.createElement("button");
  button.textContent = name;
  button.addEventListener("click", () => void cause());
  troubles.append(button);
}

void start();
