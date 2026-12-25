// Child process for auth.test.ts. Better Auth skips its own origin check when it thinks it runs
// under tests (NODE_ENV=test or TEST set, read once at load), so this runs with
// NODE_ENV=production and no TEST, like `next start`, and calls Better Auth's handler directly,
// without our route in front. Prints one JSON line of statuses.
import pg from "pg";
import { createAuth } from "../../../src/lib/auth/auth.ts";

const origin = "http://localhost:3200";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL!, max: 2 });
const auth = createAuth({
  pool,
  appUrl: origin,
  secret: "integration-test-secret-0123456789abcdef",
  demoMode: true,
  magicLink: null,
});
let n = 0;
const post = (path: string, headers: Record<string, string>) =>
  auth.handler(
    new Request(`${origin}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-slatehour-client-ip": `192.0.2.${(n += 1)}`,
        ...headers,
      },
      body: JSON.stringify(path === "/sign-in/demo" ? { account: "dana" } : {}),
    }),
  );

const ok = await post("/sign-in/demo", { origin });
const cookie = ok.headers.getSetCookie()[0]!.split(";")[0]!;
const result = {
  sameSiteSignIn: ok.status,
  foreignSignIn: (
    await post("/sign-in/demo", {
      origin: "https://evil.example",
      "sec-fetch-site": "cross-site",
      "sec-fetch-mode": "cors",
    })
  ).status,
  foreignSignOut: (await post("/sign-out", { cookie, origin: "https://evil.example" })).status,
  stillSignedIn: (await auth.api.getSession({ headers: new Headers({ cookie }) })) !== null,
  sameSiteSignOut: (await post("/sign-out", { cookie, origin })).status,
};
console.log(JSON.stringify(result));
await pool.end();
