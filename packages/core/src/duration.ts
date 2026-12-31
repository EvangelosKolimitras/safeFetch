/** A length of time with its unit, so seconds can't be taken for milliseconds: `"500ms"`, `"30s"`, `"5m"`. */
export type Duration = `${number}ms` | `${number}s` | `${number}m`;

const UNITS = { ms: 1, s: 1000, m: 60_000 };
/** A timer set for longer than this fires at once. */
const LONGEST = 2 ** 31 - 1;

/** A duration in milliseconds; `undefined` when it isn't one a timer can wait for. */
export function toMilliseconds(duration: string): number | undefined {
  const [, amount, unit] = /^(\d+(?:\.\d+)?)(ms|s|m)$/.exec(duration) ?? [];
  if (amount === undefined || (unit !== "ms" && unit !== "s" && unit !== "m")) return undefined;
  const ms = Number(amount) * UNITS[unit];
  return ms > 0 && ms <= LONGEST ? ms : undefined;
}
