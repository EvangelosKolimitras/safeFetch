export type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
export const assertType = <T extends true>(_: T): void => {};
/** Type-check `fn` without running it. */
export const typeOnly = (_fn: () => void): void => {};
