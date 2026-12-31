import { send } from "./headers-check";
send("/x", { headers: { "If-None-Match": "a", "content-type": "b", "X-Trace": "1" } });
declare const s: string; send("/x", { headers: { Accept: s } });
send("/x", { headers: { "If-Non-Match": "a" } });      // typo
send("/x", { headers: { ETag: "a" } });                // response only
send("/x", { headers: { cookie: "a" } });              // forbidden
send("/x", { headers: { "X-Name": "a\r\nX-Admin: 1" } }); // injection
send("/x", { headers: { "Sec-Fetch-Mode": "a" } });    // not in the registry
