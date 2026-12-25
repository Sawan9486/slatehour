import { readdirSync } from "node:fs";
import path from "node:path";
import {
  ENTRY_PAGES,
  HANDLERS,
  OWNER_PAGES,
  PUBLIC_PAGES,
  STAFF_PAGES,
  TOKEN_PAGES,
  UNKNOWN_PAGES,
} from "../e2e/routes";

const app = path.resolve(import.meta.dirname, "../../src/app");
const found = (file: RegExp) =>
  readdirSync(app, { recursive: true, encoding: "utf8" })
    .filter((f) => file.test(path.basename(f)))
    .map((f) => `/${path.dirname(f)}`.replace("/.", "/"))
    .sort();

describe("the list of routes (tests/e2e/routes.ts)", () => {
  it("has every page, once", () => {
    const listed = [
      PUBLIC_PAGES,
      TOKEN_PAGES,
      ENTRY_PAGES,
      STAFF_PAGES,
      OWNER_PAGES,
      UNKNOWN_PAGES,
    ].flat();
    expect([...listed].sort()).toEqual(found(/^page\.tsx$/));
  });
  it("has every route handler", () => {
    expect(Object.keys(HANDLERS).sort()).toEqual(found(/^route\.ts$/));
  });
});
