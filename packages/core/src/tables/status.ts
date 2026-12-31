// Written by `bun run tables` from https://www.iana.org/assignments/http-status-codes and scripts/sources.ts. Don't edit.

/** Every HTTP status code there is, registered or not, and its name. */
export interface StatusNames {
  /** Continue. RFC 9110, Section 15.2.1 */
  readonly 100: "Continue";
  /** Switching Protocols. RFC 9110, Section 15.2.2 */
  readonly 101: "Switching Protocols";
  /** Processing. RFC 2518 */
  readonly 102: "Processing";
  /** Early Hints. RFC 8297 */
  readonly 103: "Early Hints";
  /** Upload Resumption Supported. draft-ietf-httpbis-resumable-upload-05 */
  readonly 104: "Upload Resumption Supported";
  /** OK. RFC 9110, Section 15.3.1 */
  readonly 200: "OK";
  /** Created. RFC 9110, Section 15.3.2 */
  readonly 201: "Created";
  /** Accepted. RFC 9110, Section 15.3.3 */
  readonly 202: "Accepted";
  /** Non-Authoritative Information. RFC 9110, Section 15.3.4 */
  readonly 203: "Non-Authoritative Information";
  /** No Content. RFC 9110, Section 15.3.5 */
  readonly 204: "No Content";
  /** Reset Content. RFC 9110, Section 15.3.6 */
  readonly 205: "Reset Content";
  /** Partial Content. RFC 9110, Section 15.3.7 */
  readonly 206: "Partial Content";
  /** Multi-Status. RFC 4918 */
  readonly 207: "Multi-Status";
  /** Already Reported. RFC 5842 */
  readonly 208: "Already Reported";
  /** This is fine. Not registered; used by Apache, informally. Not confirmed by its vendor's own documentation. */
  readonly 218: "This is fine";
  /** IM Used. RFC 3229 */
  readonly 226: "IM Used";
  /** Multiple Choices. RFC 9110, Section 15.4.1 */
  readonly 300: "Multiple Choices";
  /** Moved Permanently. RFC 9110, Section 15.4.2 */
  readonly 301: "Moved Permanently";
  /** Found. RFC 9110, Section 15.4.3 */
  readonly 302: "Found";
  /** See Other. RFC 9110, Section 15.4.4 */
  readonly 303: "See Other";
  /** Not Modified. RFC 9110, Section 15.4.5 */
  readonly 304: "Not Modified";
  /** Use Proxy. RFC 9110, Section 15.4.6 */
  readonly 305: "Use Proxy";
  /** Unused. RFC 9110, Section 15.4.7 */
  readonly 306: "Unused";
  /** Temporary Redirect. RFC 9110, Section 15.4.8 */
  readonly 307: "Temporary Redirect";
  /** Permanent Redirect. RFC 9110, Section 15.4.9 */
  readonly 308: "Permanent Redirect";
  /** Bad Request. RFC 9110, Section 15.5.1 */
  readonly 400: "Bad Request";
  /** Unauthorized. RFC 9110, Section 15.5.2 */
  readonly 401: "Unauthorized";
  /** Payment Required. RFC 9110, Section 15.5.3 */
  readonly 402: "Payment Required";
  /** Forbidden. RFC 9110, Section 15.5.4 */
  readonly 403: "Forbidden";
  /** Not Found. RFC 9110, Section 15.5.5 */
  readonly 404: "Not Found";
  /** Method Not Allowed. RFC 9110, Section 15.5.6 */
  readonly 405: "Method Not Allowed";
  /** Not Acceptable. RFC 9110, Section 15.5.7 */
  readonly 406: "Not Acceptable";
  /** Proxy Authentication Required. RFC 9110, Section 15.5.8 */
  readonly 407: "Proxy Authentication Required";
  /** Request Timeout. RFC 9110, Section 15.5.9 */
  readonly 408: "Request Timeout";
  /** Conflict. RFC 9110, Section 15.5.10 */
  readonly 409: "Conflict";
  /** Gone. RFC 9110, Section 15.5.11 */
  readonly 410: "Gone";
  /** Length Required. RFC 9110, Section 15.5.12 */
  readonly 411: "Length Required";
  /** Precondition Failed. RFC 9110, Section 15.5.13 */
  readonly 412: "Precondition Failed";
  /** Content Too Large. RFC 9110, Section 15.5.14 */
  readonly 413: "Content Too Large";
  /** URI Too Long. RFC 9110, Section 15.5.15 */
  readonly 414: "URI Too Long";
  /** Unsupported Media Type. RFC 9110, Section 15.5.16 */
  readonly 415: "Unsupported Media Type";
  /** Range Not Satisfiable. RFC 9110, Section 15.5.17 */
  readonly 416: "Range Not Satisfiable";
  /** Expectation Failed. RFC 9110, Section 15.5.18 */
  readonly 417: "Expectation Failed";
  /** I'm a teapot. RFC 9110, Section 15.5.19 */
  readonly 418: "I'm a teapot";
  /** Page Expired. Not registered; used by Laravel. https://github.com/laravel/framework/blob/12.x/src/Illuminate/Foundation/Exceptions/Handler.php */
  readonly 419: "Page Expired";
  /** Method Failure / Enhance Your Calm. Not registered; used by Spring / Twitter's old API. https://github.com/spring-projects/spring-framework/blob/6.2.x/spring-web/src/main/java/org/springframework/http/HttpStatus.java */
  readonly 420: "Method Failure / Enhance Your Calm";
  /** Misdirected Request. RFC 9110, Section 15.5.20 */
  readonly 421: "Misdirected Request";
  /** Unprocessable Content. RFC 9110, Section 15.5.21 */
  readonly 422: "Unprocessable Content";
  /** Locked. RFC 4918 */
  readonly 423: "Locked";
  /** Failed Dependency. RFC 4918 */
  readonly 424: "Failed Dependency";
  /** Too Early. RFC 8470 */
  readonly 425: "Too Early";
  /** Upgrade Required. RFC 9110, Section 15.5.22 */
  readonly 426: "Upgrade Required";
  /** Precondition Required. RFC 6585 */
  readonly 428: "Precondition Required";
  /** Too Many Requests. RFC 6585 */
  readonly 429: "Too Many Requests";
  /** Request Header Fields Too Large / Shopify Security Rejection. Not registered; used by Shopify. https://shopify.dev/docs/api/usage/response-codes */
  readonly 430: "Request Header Fields Too Large / Shopify Security Rejection";
  /** Request Header Fields Too Large. RFC 6585 */
  readonly 431: "Request Header Fields Too Large";
  /** Login Time-out. Not registered; used by IIS. Not confirmed by its vendor's own documentation. */
  readonly 440: "Login Time-out";
  /** No Response. Not registered; used by nginx, only in its log. https://github.com/nginx/nginx/blob/master/src/http/ngx_http_request.h */
  readonly 444: "No Response";
  /** Retry With. Not registered; used by IIS. Not confirmed by its vendor's own documentation. */
  readonly 449: "Retry With";
  /** Blocked by Windows Parental Controls. Not registered; used by Microsoft. Not confirmed by its vendor's own documentation. */
  readonly 450: "Blocked by Windows Parental Controls";
  /** Unavailable For Legal Reasons. RFC 7725 */
  readonly 451: "Unavailable For Legal Reasons";
  /** Client Closed Connection. Not registered; used by AWS load balancers. https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-troubleshooting.html */
  readonly 460: "Client Closed Connection";
  /** Too Many Forwarded Addresses. Not registered; used by AWS load balancers. https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-troubleshooting.html */
  readonly 463: "Too Many Forwarded Addresses";
  /** Incompatible Protocol. Not registered; used by AWS load balancers. https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-troubleshooting.html */
  readonly 464: "Incompatible Protocol";
  /** Request Header Too Large. Not registered; used by nginx. https://github.com/nginx/nginx/blob/master/src/http/ngx_http_request.h */
  readonly 494: "Request Header Too Large";
  /** SSL Certificate Error. Not registered; used by nginx. https://github.com/nginx/nginx/blob/master/src/http/ngx_http_request.h */
  readonly 495: "SSL Certificate Error";
  /** SSL Certificate Required. Not registered; used by nginx. https://github.com/nginx/nginx/blob/master/src/http/ngx_http_request.h */
  readonly 496: "SSL Certificate Required";
  /** HTTP Request Sent to HTTPS Port. Not registered; used by nginx. https://github.com/nginx/nginx/blob/master/src/http/ngx_http_request.h */
  readonly 497: "HTTP Request Sent to HTTPS Port";
  /** Invalid Token. Not registered; used by ArcGIS. Not confirmed by its vendor's own documentation. */
  readonly 498: "Invalid Token";
  /** Client Closed Request / Token Required. Not registered; used by nginx / ArcGIS. https://github.com/nginx/nginx/blob/master/src/http/ngx_http_request.h */
  readonly 499: "Client Closed Request / Token Required";
  /** Internal Server Error. RFC 9110, Section 15.6.1 */
  readonly 500: "Internal Server Error";
  /** Not Implemented. RFC 9110, Section 15.6.2 */
  readonly 501: "Not Implemented";
  /** Bad Gateway. RFC 9110, Section 15.6.3 */
  readonly 502: "Bad Gateway";
  /** Service Unavailable. RFC 9110, Section 15.6.4 */
  readonly 503: "Service Unavailable";
  /** Gateway Timeout. RFC 9110, Section 15.6.5 */
  readonly 504: "Gateway Timeout";
  /** HTTP Version Not Supported. RFC 9110, Section 15.6.6 */
  readonly 505: "HTTP Version Not Supported";
  /** Variant Also Negotiates. RFC 2295 */
  readonly 506: "Variant Also Negotiates";
  /** Insufficient Storage. RFC 4918 */
  readonly 507: "Insufficient Storage";
  /** Loop Detected. RFC 5842 */
  readonly 508: "Loop Detected";
  /** Bandwidth Limit Exceeded. Not registered; used by Apache and cPanel. https://github.com/spring-projects/spring-framework/blob/main/spring-web/src/main/java/org/springframework/http/HttpStatus.java */
  readonly 509: "Bandwidth Limit Exceeded";
  /** Not Extended. RFC 2774; Status change of HTTP experiments to Historic */
  readonly 510: "Not Extended";
  /** Network Authentication Required. RFC 6585 */
  readonly 511: "Network Authentication Required";
  /** Web Server Returned an Unknown Error. Not registered; used by Cloudflare. https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/ */
  readonly 520: "Web Server Returned an Unknown Error";
  /** Web Server Is Down. Not registered; used by Cloudflare. https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/ */
  readonly 521: "Web Server Is Down";
  /** Connection Timed Out. Not registered; used by Cloudflare. https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/ */
  readonly 522: "Connection Timed Out";
  /** Origin Is Unreachable. Not registered; used by Cloudflare. https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/ */
  readonly 523: "Origin Is Unreachable";
  /** A Timeout Occurred. Not registered; used by Cloudflare. https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/ */
  readonly 524: "A Timeout Occurred";
  /** SSL Handshake Failed. Not registered; used by Cloudflare. https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/ */
  readonly 525: "SSL Handshake Failed";
  /** Invalid SSL Certificate. Not registered; used by Cloudflare. https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/ */
  readonly 526: "Invalid SSL Certificate";
  /** Railgun Error. Not registered; used by Cloudflare, until it retired Railgun. Not confirmed by its vendor's own documentation. */
  readonly 527: "Railgun Error";
  /** Site Is Overloaded. Not registered; used by SSL Labs. https://github.com/ssllabs/ssllabs-scan/blob/master/ssllabs-api-docs-v3.md */
  readonly 529: "Site Is Overloaded";
  /** Origin Unavailable / Site Is Frozen. Not registered; used by Cloudflare and Shopify / Pantheon. https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/ */
  readonly 530: "Origin Unavailable / Site Is Frozen";
  /** Temporarily Disabled. Not registered; used by Shopify. https://shopify.dev/docs/api/usage/response-codes */
  readonly 540: "Temporarily Disabled";
  /** Unauthorized. Not registered; used by AWS load balancers. https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-troubleshooting.html */
  readonly 561: "Unauthorized";
  /** JWKS Request Failed. Not registered; used by AWS load balancers. https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-troubleshooting.html */
  readonly 562: "JWKS Request Failed";
  /** Network Read Timeout. Not registered; used by some proxies. Not confirmed by its vendor's own documentation. */
  readonly 598: "Network Read Timeout";
  /** Network Connect Timeout. Not registered; used by some proxies. Not confirmed by its vendor's own documentation. */
  readonly 599: "Network Connect Timeout";
  /** Unexpected Token. Not registered; used by Shopify. https://shopify.dev/docs/api/usage/response-codes */
  readonly 783: "Unexpected Token";
  /** Request Denied. Not registered; used by LinkedIn. Not confirmed by its vendor's own documentation. */
  readonly 999: "Request Denied";
}

/** {@link StatusNames} at run time. */
export const STATUS_NAMES: StatusNames = {
  100: "Continue",
  101: "Switching Protocols",
  102: "Processing",
  103: "Early Hints",
  104: "Upload Resumption Supported",
  200: "OK",
  201: "Created",
  202: "Accepted",
  203: "Non-Authoritative Information",
  204: "No Content",
  205: "Reset Content",
  206: "Partial Content",
  207: "Multi-Status",
  208: "Already Reported",
  218: "This is fine",
  226: "IM Used",
  300: "Multiple Choices",
  301: "Moved Permanently",
  302: "Found",
  303: "See Other",
  304: "Not Modified",
  305: "Use Proxy",
  306: "Unused",
  307: "Temporary Redirect",
  308: "Permanent Redirect",
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  407: "Proxy Authentication Required",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  411: "Length Required",
  412: "Precondition Failed",
  413: "Content Too Large",
  414: "URI Too Long",
  415: "Unsupported Media Type",
  416: "Range Not Satisfiable",
  417: "Expectation Failed",
  418: "I'm a teapot",
  419: "Page Expired",
  420: "Method Failure / Enhance Your Calm",
  421: "Misdirected Request",
  422: "Unprocessable Content",
  423: "Locked",
  424: "Failed Dependency",
  425: "Too Early",
  426: "Upgrade Required",
  428: "Precondition Required",
  429: "Too Many Requests",
  430: "Request Header Fields Too Large / Shopify Security Rejection",
  431: "Request Header Fields Too Large",
  440: "Login Time-out",
  444: "No Response",
  449: "Retry With",
  450: "Blocked by Windows Parental Controls",
  451: "Unavailable For Legal Reasons",
  460: "Client Closed Connection",
  463: "Too Many Forwarded Addresses",
  464: "Incompatible Protocol",
  494: "Request Header Too Large",
  495: "SSL Certificate Error",
  496: "SSL Certificate Required",
  497: "HTTP Request Sent to HTTPS Port",
  498: "Invalid Token",
  499: "Client Closed Request / Token Required",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
  505: "HTTP Version Not Supported",
  506: "Variant Also Negotiates",
  507: "Insufficient Storage",
  508: "Loop Detected",
  509: "Bandwidth Limit Exceeded",
  510: "Not Extended",
  511: "Network Authentication Required",
  520: "Web Server Returned an Unknown Error",
  521: "Web Server Is Down",
  522: "Connection Timed Out",
  523: "Origin Is Unreachable",
  524: "A Timeout Occurred",
  525: "SSL Handshake Failed",
  526: "Invalid SSL Certificate",
  527: "Railgun Error",
  529: "Site Is Overloaded",
  530: "Origin Unavailable / Site Is Frozen",
  540: "Temporarily Disabled",
  561: "Unauthorized",
  562: "JWKS Request Failed",
  598: "Network Read Timeout",
  599: "Network Connect Timeout",
  783: "Unexpected Token",
  999: "Request Denied",
};

/** The status codes in IANA's registry. */
export type RegisteredStatus =
  | 100 | 101 | 102 | 103 | 104 | 200 | 201 | 202 | 203 | 204 | 205 | 206 | 207 | 208 | 226 | 300 | 301 | 302 | 303 | 304 | 305 | 306 | 307 | 308 | 400 | 401 | 402 | 403 | 404 | 405 | 406 | 407 | 408 | 409 | 410 | 411 | 412 | 413 | 414 | 415 | 416 | 417 | 418 | 421 | 422 | 423 | 424 | 425 | 426 | 428 | 429 | 431 | 451 | 500 | 501 | 502 | 503 | 504 | 505 | 506 | 507 | 508 | 510 | 511;
