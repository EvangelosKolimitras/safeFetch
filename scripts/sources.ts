/** What no registry says, written by hand: the generator puts it into the tables. */

export interface VendorStatus {
  readonly name: string;
  readonly usedBy: string;
  /** Where the vendor (or its source code) says so; without one, it rests on Wikipedia's list. */
  readonly source?: string;
}

const NGINX = "https://github.com/nginx/nginx/blob/master/src/http/ngx_http_request.h";
const CLOUDFLARE = "https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/";
const AWS = "https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-troubleshooting.html";
const SHOPIFY = "https://shopify.dev/docs/api/usage/response-codes";

/** Codes nobody registered and servers send anyway. A code two vendors use differently has both names: which one it was, nobody can tell. */
export const VENDOR_STATUSES: Readonly<Record<number, VendorStatus>> = {
  218: { name: "This is fine", usedBy: "Apache, informally" },
  419: { name: "Page Expired", usedBy: "Laravel", source: "https://github.com/laravel/framework/blob/12.x/src/Illuminate/Foundation/Exceptions/Handler.php" },
  420: { name: "Method Failure / Enhance Your Calm", usedBy: "Spring / Twitter's old API", source: "https://github.com/spring-projects/spring-framework/blob/6.2.x/spring-web/src/main/java/org/springframework/http/HttpStatus.java" },
  430: { name: "Request Header Fields Too Large / Shopify Security Rejection", usedBy: "Shopify", source: SHOPIFY },
  440: { name: "Login Time-out", usedBy: "IIS" },
  444: { name: "No Response", usedBy: "nginx, only in its log", source: NGINX },
  449: { name: "Retry With", usedBy: "IIS" },
  450: { name: "Blocked by Windows Parental Controls", usedBy: "Microsoft" },
  460: { name: "Client Closed Connection", usedBy: "AWS load balancers", source: AWS },
  463: { name: "Too Many Forwarded Addresses", usedBy: "AWS load balancers", source: AWS },
  464: { name: "Incompatible Protocol", usedBy: "AWS load balancers", source: AWS },
  494: { name: "Request Header Too Large", usedBy: "nginx", source: NGINX },
  495: { name: "SSL Certificate Error", usedBy: "nginx", source: NGINX },
  496: { name: "SSL Certificate Required", usedBy: "nginx", source: NGINX },
  497: { name: "HTTP Request Sent to HTTPS Port", usedBy: "nginx", source: NGINX },
  498: { name: "Invalid Token", usedBy: "ArcGIS" },
  499: { name: "Client Closed Request / Token Required", usedBy: "nginx / ArcGIS", source: NGINX },
  509: { name: "Bandwidth Limit Exceeded", usedBy: "Apache and cPanel", source: "https://github.com/spring-projects/spring-framework/blob/main/spring-web/src/main/java/org/springframework/http/HttpStatus.java" },
  520: { name: "Web Server Returned an Unknown Error", usedBy: "Cloudflare", source: CLOUDFLARE },
  521: { name: "Web Server Is Down", usedBy: "Cloudflare", source: CLOUDFLARE },
  522: { name: "Connection Timed Out", usedBy: "Cloudflare", source: CLOUDFLARE },
  523: { name: "Origin Is Unreachable", usedBy: "Cloudflare", source: CLOUDFLARE },
  524: { name: "A Timeout Occurred", usedBy: "Cloudflare", source: CLOUDFLARE },
  525: { name: "SSL Handshake Failed", usedBy: "Cloudflare", source: CLOUDFLARE },
  526: { name: "Invalid SSL Certificate", usedBy: "Cloudflare", source: CLOUDFLARE },
  527: { name: "Railgun Error", usedBy: "Cloudflare, until it retired Railgun" },
  529: { name: "Site Is Overloaded", usedBy: "SSL Labs", source: "https://github.com/ssllabs/ssllabs-scan/blob/master/ssllabs-api-docs-v3.md" },
  530: { name: "Origin Unavailable / Site Is Frozen", usedBy: "Cloudflare and Shopify / Pantheon", source: CLOUDFLARE },
  540: { name: "Temporarily Disabled", usedBy: "Shopify", source: SHOPIFY },
  561: { name: "Unauthorized", usedBy: "AWS load balancers", source: AWS },
  562: { name: "JWKS Request Failed", usedBy: "AWS load balancers", source: AWS },
  598: { name: "Network Read Timeout", usedBy: "some proxies" },
  599: { name: "Network Connect Timeout", usedBy: "some proxies" },
  783: { name: "Unexpected Token", usedBy: "Shopify", source: SHOPIFY },
  999: { name: "Request Denied", usedBy: "LinkedIn" },
};

/** Names the registry gives without a meaning. */
export const STATUS_NAME_FIXES: Readonly<Record<number, string>> = { 306: "Unused", 418: "I'm a teapot" };

/** `fetch()` refuses these, or they aren't methods a client sends. */
export const UNSENDABLE_METHODS: readonly string[] = ["CONNECT", "TRACE", "PRI", "*"];

/** Fields that are in wide use and not in the registry. */
export const UNREGISTERED_FIELDS: readonly string[] = ["Idempotency-Key"];

/** Forbidden request headers of the Fetch standard: browsers drop them without a word. `Proxy-*` and `Sec-*` are added by the generator. */
export const FORBIDDEN_FIELDS: readonly string[] = [
  "Accept-Charset", "Accept-Encoding", "Access-Control-Request-Headers", "Access-Control-Request-Method", "Connection", "Content-Length",
  "Cookie", "Cookie2", "Date", "Expect", "Host", "Keep-Alive", "Origin", "Referer", "Set-Cookie", "TE", "Trailer", "Transfer-Encoding", "Upgrade", "Via",
];

/** Only servers send these. The registry doesn't say who sends a field: this is from the RFCs and specs that define them. */
export const RESPONSE_FIELDS: readonly string[] = [
  "Accept-CH", "Accept-Patch", "Accept-Post", "Accept-Query", "Accept-Ranges", "Access-Control-Allow-Credentials", "Access-Control-Allow-Headers",
  "Access-Control-Allow-Methods", "Access-Control-Allow-Origin", "Access-Control-Expose-Headers", "Access-Control-Max-Age", "Activate-Storage-Access",
  "Age", "Allow", "Alt-Svc", "Authentication-Control", "Authentication-Info", "Cache-Status", "Clear-Site-Data", "Content-Security-Policy",
  "Content-Security-Policy-Report-Only", "Cross-Origin-Embedder-Policy", "Cross-Origin-Embedder-Policy-Report-Only", "Cross-Origin-Opener-Policy",
  "Cross-Origin-Opener-Policy-Report-Only", "Cross-Origin-Resource-Policy", "Deprecation", "DPoP-Nonce", "ETag", "Expect-CT", "Expires", "Last-Modified",
  "Location", "Memento-Datetime", "NEL", "No-Vary-Search", "Optional-WWW-Authenticate", "Origin-Agent-Cluster", "Permissions-Policy", "Preference-Applied",
  "Public-Key-Pins", "Public-Key-Pins-Report-Only", "Referrer-Policy", "Refresh", "Replay-Nonce", "Reporting-Endpoints", "Retry-After", "Schedule-Tag",
  "Server", "Server-Timing", "Set-Cookie", "Set-Cookie2", "Strict-Transport-Security", "Sunset", "Timing-Allow-Origin", "Use-As-Dictionary", "Vary",
  "WWW-Authenticate", "X-Content-Type-Options", "X-Frame-Options",
];
