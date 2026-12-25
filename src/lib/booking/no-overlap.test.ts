import { readFileSync } from "node:fs";
import path from "node:path";
import { NO_OVERLAP_SQL } from "./no-overlap";

const flat = (s: string) => s.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")");

it("the home page prints the database's own rule", () => {
  const sql = readFileSync(
    path.resolve(import.meta.dirname, "../../../db/migrations/0004_constraints.sql"),
    "utf8",
  );
  expect(flat(sql)).toContain(flat(NO_OVERLAP_SQL));
});
