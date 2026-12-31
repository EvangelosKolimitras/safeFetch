import { noRawFetch } from "../src/no-raw-fetch.ts";
import { testerFor } from "./tester.ts";

testerFor("ts").run("no-raw-fetch", noRawFetch, {
  invalid: [
    { code: `await fetch("/a");`, errors: [{ messageId: "raw", data: { name: "fetch()" } }] },
    { code: `window.fetch("/a"); globalThis["fetch"]("/a"); self.fetch!("/a");`, errors: 3 },
    { code: `new XMLHttpRequest(); new window.XMLHttpRequest();`, errors: [{ messageId: "raw", data: { name: "XMLHttpRequest" } }, { messageId: "raw" }] },
  ],
  valid: [
    `function load(fetch: (url: string) => void) { fetch("/a"); }`,
    `import { fetch } from "./own"; fetch("/a");`,
    `const api = createClient({ baseUrl: "/api", fetch });`,
    `repository.fetch("/a"); const window = { fetch() {} }; window.fetch();`,
  ],
});
