import * as sf from "@osofos/safefetch";
import type { Client } from "@osofos/safefetch";
export const orders = sf.createClient({ baseUrl: "/orders" });
export const typed: Client = make();
