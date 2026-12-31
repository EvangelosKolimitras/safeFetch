/** Every gate, side by side: what CI runs, and what to run before a commit. */
const GATES = [
  "test:types", "test", "lint", "check:size", "check:type-speed", "check:package",
  // A change at IANA is news for whoever works on the tables, not a reason for someone's pull request to fail
  ...(process.env["CI"] === undefined ? ["check:tables"] : []),
];

const results = await Promise.all(GATES.map(async (gate) => {
  const start = performance.now();
  const run = Bun.spawn(["bun", "run", gate], { stdout: "pipe", stderr: "pipe", cwd: new URL("..", import.meta.url).pathname });
  const [out, err, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
  console.log(`${code === 0 ? "✓" : "✗"} ${gate} (${((performance.now() - start) / 1000).toFixed(1)} s)`);
  return { gate, code, text: out + err };
}));
const failed = results.filter(({ code }) => code !== 0);
for (const { gate, text } of failed) console.error(`\n── ${gate}\n${text}`);
process.exit(failed.length === 0 ? 0 : 1);
