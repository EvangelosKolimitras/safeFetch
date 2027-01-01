/**
 * The library on real pages: `bun run check:browsers`, or only some of them
 * with `bun run check:browsers webkit safari`. Chromium, Firefox and WebKit
 * come from Playwright (`bunx playwright-core install chromium firefox
 * webkit`); Safari is the one of the Mac this runs on. It has to trust the
 * certificate first, which `bun run check:browsers certificate` makes.
 */
import { createHash, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { chromium, firefox, webkit } from "playwright-core";
import { serve, type Finding } from "./serve.ts";

const ENGINES = { chromium, firefox, webkit };
const folder = new URL("../../../../node_modules/.cache/browsers/", import.meta.url).pathname;
const keyFile = `${folder}key.pem`, certFile = `${folder}cert.pem`;

if (!existsSync(certFile)) {
  mkdirSync(folder, { recursive: true });
  const made = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-addext", "extendedKeyUsage=serverAuth", "-keyout", keyFile, "-out", certFile]);
  if (!made.success) throw new Error(made.stderr.toString());
}
const wanted = process.argv.slice(2);
if (wanted[0] === "certificate") {
  console.log(certFile);
  process.exit();
}

const built = await Bun.build({ entrypoints: [`${import.meta.dir}/page.ts`], target: "browser" });
const js = await built.outputs[0]?.text() ?? "";
if (!built.success) throw new Error(built.logs.map((log) => log.message).join("\n"));

const tls = { key: readFileSync(keyFile, "utf8"), cert: readFileSync(certFile, "utf8") };
/** Chromium speaks HTTP/3 to a certificate of our own only when told to, and for which port. */
const QUIC = 4798;
let failed = false;

/** Those that don't say that an answer broke off: Playwright's WebKit for Linux, over HTTP/2. */
const isDeaf = (browser: string, protocol: Protocol): boolean => process.platform === "linux" && browser.startsWith("webkit") && protocol === "h2";

type Protocol = "http/1.1" | "h2" | "h3";

/** Open a page with a server of its own, and compare what it found. */
async function visit(browser: string, protocol: Protocol, open: (url: string) => Promise<unknown>): Promise<void> {
  const name = `${browser}, ${protocol}`;
  const start = performance.now();
  const { promise, resolve, reject } = Promise.withResolvers<readonly Finding[]>();
  const server = serve(js, resolve, protocol === "http/1.1" ? undefined : tls, protocol === "h3" ? QUIC : undefined);
  const timer = setTimeout(() => { reject(new Error(`${protocol}: the page said nothing for 40 seconds`)); }, 40_000);
  const findings = await Promise.all([promise, open(server.url(protocol, isDeaf(browser, protocol)))]).then(([all]) => all).finally(() => {
    clearTimeout(timer);
    server.stop();
  });
  // As JSON, which is how the page sent them
  const wrong = findings.filter(({ got, want }) => !Bun.deepEquals(got, want));
  failed ||= wrong.length > 0;
  console.log(`${wrong.length === 0 ? "✓" : "✗"} ${name}: ${findings.length - wrong.length} of ${findings.length} (${((performance.now() - start) / 1000).toFixed(1)} s)`);
  for (const { name: check, got, want } of wrong) console.log(`    ${check}\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`);
}

async function engine(kind: keyof typeof ENGINES): Promise<void> {
  const key = createHash("sha256").update(new X509Certificate(tls.cert).publicKey.export({ type: "spki", format: "der" })).digest("base64");
  const browser = await ENGINES[kind].launch({ ...(kind === "chromium" && { args: [`--ignore-certificate-errors-spki-list=${key}`, `--origin-to-force-quic-on=localhost:${QUIC}`] }) });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const name = `${kind} ${browser.version()}`;
    const open = async (url: string): Promise<unknown> => (await context.newPage()).goto(url);
    const protocols = ["http/1.1", "h2", ...(kind === "chromium" ? ["h3"] as const : [])] as const;
    await Promise.all(protocols.map((protocol) => visit(name, protocol, open)));
  } finally {
    await browser.close();
  }
}

/** Safari has no Playwright: this is what it has, [WebDriver](https://www.w3.org/TR/webdriver2/). */
async function safari(): Promise<void> {
  const port = 4799, driver = Bun.spawn(["safaridriver", "-p", String(port)], { stdout: "ignore", stderr: "inherit" });
  const ask = async (method: string, path: string, body?: object): Promise<unknown> => {
    // oxlint-disable-next-line safefetch/no-raw-fetch -- what checks the library doesn't rest on it
    const response = await fetch(`http://localhost:${port}${path}`, { method, ...(body && { body: JSON.stringify(body) }) });
    const { value } = await response.json() as { value: unknown };
    if (!response.ok) throw new Error(`safaridriver: ${JSON.stringify(value)}`);
    return value;
  };
  let session: string | undefined, version = "";
  try {
    for (let tries = 0; session === undefined; tries++) {
      try {
        const made = await ask("POST", "/session", { capabilities: { alwaysMatch: { browserName: "safari" } } }) as { sessionId: string; capabilities: { browserVersion: string } };
        session = made.sessionId;
        version = made.capabilities.browserVersion;
      } catch (error) {
        // It takes a moment to start
        if (tries === 20 || (error instanceof Error && error.message.startsWith("safaridriver"))) throw error;
        await Bun.sleep(250);
      }
    }
    // One window, so one page after the other
    for (const protocol of ["http/1.1", "h2"] as const) await visit(`safari ${version}`, protocol, (url) => ask("POST", `/session/${session}/url`, { url }));
  } finally {
    if (session !== undefined) await ask("DELETE", `/session/${session}`);
    driver.kill();
  }
}

const names = wanted.length > 0 ? wanted : [...Object.keys(ENGINES), ...(process.platform === "darwin" ? ["safari"] : [])];
await Promise.all(names.map(async (name) => {
  try {
    if (name === "safari") await safari();
    else if (name in ENGINES) await engine(name as keyof typeof ENGINES);
    else throw new Error(`there is no browser "${name}" here: chromium, firefox, webkit or safari`);
  } catch (error) {
    failed = true;
    console.error(`✗ ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}));
process.exit(failed ? 1 : 0);
