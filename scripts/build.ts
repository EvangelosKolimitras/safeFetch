/** Builds each package's `dist`: plain ES modules and their types. */
import { rm } from "node:fs/promises";

const root = new URL("..", import.meta.url).pathname;
const PACKAGES: Readonly<Record<string, readonly string[]>> = { "packages/core": ["packages/core", "packages/core/cli"], "packages/oxlint-plugin": ["packages/oxlint-plugin"], "packages/openapi": ["packages/openapi"] };

const codes = await Promise.all(Object.entries(PACKAGES).map(async ([folder, projects]) => {
  await rm(`${root}${folder}/dist`, { recursive: true, force: true });
  return Promise.all(projects.map((project) =>
    Bun.spawn(["bunx", "tsc", "-p", project, "--composite", "false", "--incremental", "false", "--declaration", "--tsBuildInfoFile", "null"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] }).exited));
}));
process.exit(codes.flat().find((code) => code !== 0) ?? 0);
