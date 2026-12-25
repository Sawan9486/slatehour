import type { NextConfig } from "next";
import { EnvError, parseEnv } from "./src/lib/env-schema";

// Validate the environment before anything builds or serves. A missing or unsafe variable stops
// here with a readable list that names the variable and never prints its value.
try {
  parseEnv(process.env);
} catch (e) {
  if (e instanceof EnvError) {
    console.error(`\n${e.message}\n`);
    process.exit(1);
  }
  throw e;
}

/** On every response; the Content-Security-Policy differs by page and is set in src/proxy.ts. */
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // For browsers that don't know frame-ancestors.
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  headers: async () => [{ source: "/:path*", headers: SECURITY_HEADERS }],
  reactStrictMode: true,
  poweredByHeader: false,
  // Don't let `next dev` write its own files into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
