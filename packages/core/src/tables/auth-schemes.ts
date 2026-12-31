// Written by `bun run tables` from https://www.iana.org/assignments/http-authschemes and scripts/sources.ts. Don't edit.

/** The registered ways to authenticate, as `Authorization` and `WWW-Authenticate` name them. */
export type AuthScheme =
  | "Basic"
  | "Bearer"
  | "Concealed"
  | "Digest"
  | "DPoP"
  | "GNAP"
  | "HOBA"
  | "Mutual"
  | "Negotiate"
  | "OAuth"
  | "PrivateToken"
  | "SCRAM-SHA-1"
  | "SCRAM-SHA-256"
  | "vapid";

/** {@link AuthScheme} at run time. */
export const AUTH_SCHEMES: readonly AuthScheme[] = ["Basic","Bearer","Concealed","Digest","DPoP","GNAP","HOBA","Mutual","Negotiate","OAuth","PrivateToken","SCRAM-SHA-1","SCRAM-SHA-256","vapid"];
