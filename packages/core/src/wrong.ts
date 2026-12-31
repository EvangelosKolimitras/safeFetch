declare const WRONG: unique symbol;

/**
 * Takes the place of an option that is wrong, so the compiler's error says
 * why. Not plain text: `"GET" & "a message"` is `never`, and the message gone.
 */
export interface Wrong<Message extends string> {
  readonly [WRONG]: Message;
}
