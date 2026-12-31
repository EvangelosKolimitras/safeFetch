/** Names for what is written: valid, and no two alike. */
const RESERVED = new Set([
  // What the written file imports and uses
  "c", "endpoint", "inputOf", "Blob", "BodyInit", "FormData", "URLSearchParams",
  ..."arguments await break case catch class const continue debugger default delete do else enum eval export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof undefined var void while with yield".split(" "),
]);

export class Names {
  readonly #taken = new Set<string>();

  /** The name itself, or with a number after it when it is taken. */
  take(wanted: string): string {
    const name = RESERVED.has(wanted) ? `${wanted}_` : wanted;
    for (let i = 1; ; i++) {
      const one = i === 1 ? name : `${name}${i}`;
      if (this.#taken.has(one)) continue;
      this.#taken.add(one);
      return one;
    }
  }

  isTaken(name: string): boolean {
    return this.#taken.has(name);
  }
}

const words = (text: string): readonly string[] => text.split(/[^\p{ID_Continue}$]+|(?<=\p{ID_Continue})_+(?=\p{ID_Continue})/u).filter((word) => word !== "");
const upper = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);
/** A name can't start with a digit. */
const started = (name: string): string => (/^[\p{ID_Start}$_]/u.test(name) ? name : `_${name}`);

/** `simple-user` as `SimpleUser`. */
export const typeName = (text: string): string => started(words(text).map(upper).join(""));
/** `repos/list-tags` as `reposListTags`. */
export function functionName(text: string): string {
  const [first = "", ...rest] = words(text);
  // `GetUser` as `getUser`, `URLInfo` as `urlInfo`
  const start = first.replace(/^\p{Lu}+(?=\p{Lu}\p{Ll}|$|[^\p{L}])|^\p{Lu}/u, (match) => match.toLowerCase());
  return started([start, ...rest.map(upper)].join(""));
}
