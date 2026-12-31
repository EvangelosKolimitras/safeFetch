import * as sf from "safefetch";
import type { Client } from "safefetch";
export const orders = sf.createClient({ baseUrl: "/orders" });
export const typed: Client = make();
