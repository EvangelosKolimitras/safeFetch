/** Builds each package's `dist`, plain ES modules and their types, and the README and license that go with it. */
import { rm } from "node:fs/promises";

const root = new URL("..", import.meta.url).pathname;
const PACKAGES: Readonly<Record<string, readonly string[]>> = { "packages/core": ["packages/core", "packages/core/cli"], "packages/oxlint-plugin": ["packages/oxlint-plugin"], "packages/openapi": ["packages/openapi"] };

const codes = await Promise.all(Object.entries(PACKAGES).map(async ([folder, projects]) => {
  await rm(`${root}${folder}/dist`, { recursive: true, force: true });
  return Promise.all(projects.map((project) =>
    Bun.spawn(["bunx", "tsc", "-p", project, "--composite", "false", "--incremental", "false", "--declaration", "--tsBuildInfoFile", "null"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] }).exited));
}));
// What npm shows for each: written once, in this repo's own pages
const READMES = { "packages/core": "README.md", "packages/oxlint-plugin": "docs/lint.md", "packages/openapi": "docs/openapi.md" };
const HOME = "https://github.com/EvangelosKolimitras/safeFetch/blob/main/";
await Promise.all(Object.entries(READMES).map(async ([folder, page]) => {
  const text = await Bun.file(`${root}${page}`).text();
  // Outside this repo, a relative link leads nowhere
  await Bun.write(`${root}${folder}/README.md`, text.replaceAll(/\]\((?![a-z]+:|#)([^)\s]+)\)/g, (_, link: string) => `](${new URL(link, HOME + page).href})`));
  await Bun.write(`${root}${folder}/LICENSE`, Bun.file(`${root}LICENSE`));
}));

process.exit(codes.flat().find((code) => code !== 0) ?? 0);
