import { api } from "./api";
export function h(e: { kind: "a" } | { kind: "b" }) {
  api.get("/x");
  Promise.resolve(1);
  switch (e.kind) { case "a": return 1; }
  return 0;
}
