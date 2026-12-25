import { DemoSignIn, MagicLinkForm, SignOutButton } from "@/components/auth/sign-in-forms";
import { DEMO_ACCOUNT_KEYS, DEMO_ACCOUNTS } from "@/lib/auth/demo-accounts";
import { Section, Sub } from "./section";

const accounts = DEMO_ACCOUNT_KEYS.map((key) => ({
  key,
  label: DEMO_ACCOUNTS[key].label,
  next: "/dashboard",
}));

// The pieces of /signin and the dashboard's sign out. The live ones call the real endpoints;
// the previews start in a fixed state and only change if you use them.
export function SignInSection() {
  return (
    <Section
      id="signin"
      note="A narrow column on the platform's paper. In demo mode, three ruled rows sign in a shared account; with Resend set up, one email field sends a one-time link. Rate limits answer with a plain sentence."
    >
      <div className="grid gap-10 md:grid-cols-2">
        <Sub title="Demo rows">
          <DemoSignIn accounts={accounts} />
        </Sub>
        <Sub title="Demo rows, rate limited">
          <DemoSignIn accounts={accounts} preview="limited" />
        </Sub>
        <Sub title="Email link">
          <MagicLinkForm next="/dashboard" />
        </Sub>
        <Sub title="Email link, sent">
          <MagicLinkForm next="/dashboard" preview="sent" />
        </Sub>
        <Sub title="Sign out">
          <SignOutButton />
        </Sub>
      </div>
    </Section>
  );
}
