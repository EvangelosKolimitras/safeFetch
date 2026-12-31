/** Writes `docs/api.md` from the source. With `--check` it writes nothing, and says what is wrong with the docs. */
import { apiPage } from "./docs/api.ts";
import { problemsIn } from "./docs/samples.ts";

const root = new URL("..", import.meta.url).pathname;
const { text, missing } = await apiPage();
const page = Bun.file(`${root}docs/api.md`);

if (!process.argv.includes("--check")) {
  await Bun.write(page, text);
  for (const one of missing) console.log(`- ${one}`);
  console.log("✓ Wrote docs/api.md");
} else {
  const guides = ["*.md", "docs/*.md", "examples/*/*.md"].flatMap((glob) => [...new Bun.Glob(glob).scanSync(root)]).toSorted();
  const pages = Object.fromEntries(await Promise.all(guides.map(async (path) => [path, await Bun.file(`${root}${path}`).text()] as const)));
  const problems = [...missing, ...(pages["docs/api.md"] === text ? [] : ["docs/api.md isn't up to date: run `bun run docs`"]), ...await problemsIn(pages)];
  for (const problem of problems) console.error(`✗ ${problem}`);
  if (problems.length === 0) console.log(`✓ ${guides.length} pages`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
