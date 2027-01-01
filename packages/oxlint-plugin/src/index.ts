/**
 * Lint rules for safeFetch. Its types decide which failures a `match()` has
 * to cover, and these rules that a failure is handled at all.
 *
 * @example
 * ```json
 * { "extends": ["./node_modules/@osofos/oxlint-plugin-safefetch/recommended.json"] }
 * ```
 *
 * @module
 */
import { eslintCompatPlugin, type Plugin } from "@oxlint/plugins";
import { mustHandle } from "./must-handle.ts";
import { noRawFetch } from "./no-raw-fetch.ts";

const plugin: Plugin = eslintCompatPlugin({ meta: { name: "safefetch" }, rules: { "must-handle": mustHandle, "no-raw-fetch": noRawFetch } });
export default plugin;
