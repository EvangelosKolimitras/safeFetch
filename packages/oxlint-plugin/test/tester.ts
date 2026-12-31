import { describe, it } from "bun:test";
import { RuleTester } from "oxlint/plugins-dev";

RuleTester.describe = describe;
// Without `it.only`, which Bun refuses to give in CI
RuleTester.it = (name, run) => it(name, run);

/** Tests a rule on TypeScript modules. */
export function testerFor(lang: "ts" | "tsx"): RuleTester {
  return new RuleTester({ languageOptions: { sourceType: "module", parserOptions: { lang } } });
}
