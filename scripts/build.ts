/** Builds `packages/core/dist`: plain ES modules and their types. */
import { rm } from "node:fs/promises";

const root = new URL("..", import.meta.url).pathname;
await rm(`${root}packages/core/dist`, { recursive: true, force: true });
const built = Bun.spawnSync(["bunx", "tsc", "-p", "packages/core", "--composite", "false", "--incremental", "false", "--declaration", "--tsBuildInfoFile", "null"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
process.exit(built.exitCode);
