// Written by `bun run tables` from the tables of safeFetch. Don't edit.

/** Every status a request can fail with. */
export const FAILURE_STATUSES: ReadonlySet<number> = new Set([300,301,302,303,304,305,306,307,308,400,401,402,403,404,405,406,407,408,409,410,411,412,413,414,415,416,417,418,419,420,421,422,423,424,425,426,428,429,430,431,440,449,450,451,460,463,464,494,495,496,497,498,499,500,501,502,503,504,505,506,507,508,509,510,511,520,521,522,523,524,525,526,527,529,530,540,561,562,598,599,783,999]);

/** Headers browsers drop from a request without a word. */
export const FORBIDDEN_HEADERS: ReadonlySet<string> = new Set(["accept-charset","accept-encoding","access-control-request-headers","access-control-request-method","connection","content-length","cookie","cookie2","date","expect","host","keep-alive","origin","proxy-authenticate","proxy-authentication-info","proxy-authorization","proxy-features","proxy-instruction","proxy-public-address","proxy-status","referer","sec-fetch-dest","sec-fetch-mode","sec-fetch-site","sec-fetch-storage-access","sec-fetch-user","sec-gpc","sec-purpose","sec-token-binding","sec-websocket-accept","sec-websocket-extensions","sec-websocket-key","sec-websocket-protocol","sec-websocket-version","set-cookie","te","trailer","transfer-encoding","upgrade","via"]);
