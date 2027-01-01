#!/usr/bin/env node
/** `npx @osofos/safefetch init`: sets up the lint rules, and checks what the types need. */
import { init } from "./init.ts";

const [command, ...rest] = process.argv.slice(2);
if (command === "init" && rest.length === 0) {
  const { lines, ready } = init(process.cwd());
  console.log(lines.join("\n"));
  process.exitCode = ready ? 0 : 1;
} else {
  console.log("Usage: safefetch init\n\nSets up oxlint with safeFetch's rules, and checks that TypeScript is strict.");
  process.exitCode = command === undefined || command === "--help" || command === "-h" ? 0 : 1;
}
