// @vitest-environment node
// `pnpm seed` runs on plain Node through scripts/ts-hooks.mjs, not through a bundler, and the
// seed now renders emails. Vitest bundles, so it can't see a Node-only load failure: this test
// runs Node itself, loads the seed's code and renders one email.
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const root = path.resolve(import.meta.dirname, "../..");
const script = `
  const { seedDemoTenants } = await import("@/lib/seed/run");
  const { renderEmail } = await import("@/lib/email/render");
  const { confirmedEmail } = await import("@/lib/email/content");
  const f = await import("@/lib/email/fixtures");
  const brand = f.SAMPLE_BRANDS["juniper-row"];
  const r = await renderEmail(
    confirmedEmail(brand, { firstName: "Lena" }, f.SAMPLE_APPOINTMENTS["juniper-row"], f.SAMPLE_LINKS("juniper-row")),
    brand,
  );
  console.log(typeof seedDemoTenants, r.html.includes("Lena"));
`;

it("the seed's code, email rendering included, loads and runs on plain Node", async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ["--import", "./scripts/ts-hooks.mjs", "--input-type=module", "-e", script],
    { cwd: root, env: { PATH: process.env.PATH ?? "", NODE_ENV: "test" } },
  );
  expect(stdout.trim()).toBe("function true");
}, 60_000);
