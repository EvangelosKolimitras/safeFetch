/**
 * The three packages always have the same version, since the generator writes
 * code for the library of its own version.
 *
 * - `bun run release version 0.2.0` writes it into each
 * - `bun run release check [v0.2.0]` says what keeps them from being published
 * - `bun run release publish` publishes to npm what isn't there yet
 */

const root = new URL("..", import.meta.url).pathname;
/** In this order: the others are for the first. */
const FOLDERS = ["core", "openapi", "oxlint-plugin"] as const;

interface Manifest { readonly name: string; readonly version: string; readonly private?: boolean }
const manifestAt = (path: string): Promise<Manifest> => Bun.file(`${root}${path}`).json() as Promise<Manifest>;
const files = [...FOLDERS.map((folder) => `packages/${folder}/package.json`), "packages/core/jsr.json"];

const [, , command, given] = process.argv;
if (command === "version" && given !== undefined && /^\d+\.\d+\.\d+(-[\w.]+)?$/.test(given)) await setVersion(given);
else if (command === "check") process.exitCode = await check(given) ? 0 : 1;
else if (command === "publish") process.exitCode = await check(undefined) && await publish() ? 0 : 1;
else {
  console.error("Usage: bun run release version <x.y.z> | check [v<x.y.z>] | publish");
  process.exitCode = 1;
}

async function setVersion(version: string): Promise<void> {
  for (const file of files) {
    const text = await Bun.file(`${root}${file}`).text();
    await Bun.write(`${root}${file}`, text.replace(/"version": "[^"]*"/, `"version": "${version}"`));
  }
  console.log(`✓ ${files.length} files have version ${version}. Next: write what is new into CHANGELOG.md`);
}

/** Whether the packages are ready, and the tag is theirs. */
async function check(tag: string | undefined): Promise<boolean> {
  const manifests = await Promise.all(files.map(async (file) => ({ file, manifest: await manifestAt(file) })));
  const version = manifests[0]?.manifest.version ?? "";
  const [changes, readme] = await Promise.all([Bun.file(`${root}CHANGELOG.md`).text(), Bun.file(`${root}README.md`).text()]);
  const entry = changes.split("\n").find((line) => line.startsWith(`## ${version} `) || line === `## ${version}`);
  const problems = [
    ...manifests.filter(({ manifest }) => manifest.version !== version).map(({ file, manifest }) => `${file} has version ${manifest.version}, and not ${version}`),
    ...manifests.filter(({ manifest }) => manifest.private === true).map(({ file }) => `${file} is private: npm refuses it until that line is gone`),
    ...(tag !== undefined && tag !== `v${version}` ? [`The tag is ${tag}, and the version ${version}`] : []),
    ...(entry === undefined ? [`CHANGELOG.md says nothing about ${version}`] : /not released/i.test(entry) ? [`CHANGELOG.md says that ${version} isn't released`] : []),
    ...(readme.includes("Not published yet") ? ["README.md says that it isn't published yet"] : []),
  ];
  for (const problem of problems) console.error(`✗ ${problem}`);
  if (problems.length === 0) console.log(`✓ ${version} is ready`);
  return problems.length === 0;
}

/** Again after one of them failed: what is there already is left out. */
async function publish(): Promise<boolean> {
  if (await Bun.spawn(["bun", "scripts/build.ts"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] }).exited !== 0) return false;
  for (const folder of FOLDERS) {
    const { name, version } = await manifestAt(`packages/${folder}/package.json`);
    const there = Bun.spawnSync(["npm", "view", `${name}@${version}`, "version"], { cwd: root });
    if (there.stdout.toString().trim() === version) {
      console.log(`- ${name} ${version} is on npm already`);
      continue;
    }
    const tag = version.includes("-") ? ["--tag", "next"] : [];
    if (await Bun.spawn(["npm", "publish", "--access", "public", ...tag], { cwd: `${root}packages/${folder}`, stdio: ["inherit", "inherit", "inherit"] }).exited !== 0) return false;
  }
  return true;
}
