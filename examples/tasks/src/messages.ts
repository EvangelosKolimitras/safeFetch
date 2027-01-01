import type { RequestError } from "@osofos/safefetch";

/** What to tell a person about a failure that needs nothing special. TypeScript complains when a kind is missing. */
export function messageFor(error: RequestError): string {
  switch (error.kind) {
    case "network": return error.offline ? "You are offline" : "We can't reach the server. Try again in a moment";
    case "timeout": return "The server takes too long. Try again in a moment";
    case "aborted": return "Stopped";
    case "auth": return "Log in to go on";
    case "http": return error.class === "5xx" ? "Our server has a problem. Try again in a while" : "The server didn't accept this";
    case "parse":
    case "invalid-data": return "We got an answer that we don't understand";
    case "invalid-request": return "This can't be sent";
  }
}
