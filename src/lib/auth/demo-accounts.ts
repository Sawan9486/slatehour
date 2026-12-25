// The three one-click demo accounts (PRD F12.4, DEMO_DATA.md section 5). The seed creates these
// users and their memberships; the demo sign-in endpoint accepts only these keys and signs in
// only a user whose ID and email both match. Fixed IDs, so a reseed keeps them.

export const DEMO_ACCOUNT_KEYS = ["dana", "marisol", "hannah"] as const;
export type DemoAccountKey = (typeof DEMO_ACCOUNT_KEYS)[number];

export type DemoAccount = {
  userId: string;
  email: string;
  name: string;
  /** Which demo tenant and staff member the seed links this user to. */
  tenantSlug: "juniper-row" | "stonecrop";
  staffKey: string;
  role: "owner" | "staff";
  /** The button label, PRD F12.4. */
  label: string;
};

export const DEMO_ACCOUNTS: Record<DemoAccountKey, DemoAccount> = {
  dana: {
    userId: "5e1a7c00-0000-4000-8000-00000000da0a",
    email: "owner@example.com",
    name: "Dana",
    tenantSlug: "juniper-row",
    staffKey: "dana",
    role: "owner",
    label: "Sign in as Dana (owner, Juniper Row)",
  },
  marisol: {
    userId: "5e1a7c00-0000-4000-8000-0000000a7150",
    email: "staff@example.com",
    name: "Marisol",
    tenantSlug: "juniper-row",
    staffKey: "marisol",
    role: "staff",
    label: "Sign in as Marisol (staff, Juniper Row)",
  },
  hannah: {
    userId: "5e1a7c00-0000-4000-8000-0000000a4a44",
    email: "clinic-owner@example.com",
    name: "Hannah",
    tenantSlug: "stonecrop",
    staffKey: "hannah",
    role: "owner",
    label: "Sign in as Hannah (owner, Stonecrop)",
  },
};
