/** Every gate, side by side: what CI runs, and what to run before a commit. */
const GATES = [
  // Each suite by itself, so that they run at the same time: together they are `bun run test`
  "test:types", "test packages/core", "test packages/oxlint-plugin", "test packages/openapi", "test examples", "lint", "check:size", "check:type-speed", "check:package", "check:docs",
  // A change at IANA is news for whoever works on the tables, not a reason for someone's pull request to fail
  ...(process.env["CI"] === undefined ? ["check:tables"] : []),
];

const results = await Promise.all(GATES.map(async (gate) => {
  const start = performance.now();
  const run = Bun.spawn(gate.startsWith("test ") ? ["bun", ...gate.split(" ")] : ["bun", "run", gate], { stdout: "pipe", stderr: "pipe", cwd: new URL("..", import.meta.url).pathname });
  const [out, err, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
  console.log(`${code === 0 ? "✓" : "✗"} ${gate} (${((performance.now() - start) / 1000).toFixed(1)} s)`);
  return { gate, code, text: out + err };
}));
const failed = results.filter(({ code }) => code !== 0);
for (const { gate, text } of failed) console.error(`\n── ${gate}\n${text}`);
process.exit(failed.length === 0 ? 0 : 1);
