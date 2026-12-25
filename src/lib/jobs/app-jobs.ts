// The app's own wiring for the scheduled jobs. Tests build their own.

import { env } from "@/env";
import { tidyTables, withTenant } from "@/lib/db";
import { deliverCopies, deliveryConfig, recordDelivery } from "@/lib/email/send";
import { appBillingDeps, paymentProvider } from "@/lib/payments/app-deps";
import { expireHolds } from "./expire-holds";
import type { Jobs } from "./handle-cron";
import { sendReminders } from "./reminders";
import { resetDemo } from "./reset-demo";
import { appTenants } from "./run-job";
import { uploadStorage } from "@/lib/uploads/storage";

export function appJobs(): Jobs {
  const config = deliveryConfig(env);
  return {
    reminders: () =>
      sendReminders(new Date(), {
        db: appTenants,
        email: { appUrl: env.NEXT_PUBLIC_APP_URL, config },
        deliver: async (tenantId, written) => {
          if (config.mode === "outbox") return;
          await withTenant(tenantId, (tx) =>
            deliverCopies(written, config, null, recordDelivery(tx)),
          );
        },
      }),
    "expire-holds": async () => {
      const provider = paymentProvider();
      const processed = await expireHolds(new Date(), appTenants, provider ? { provider } : null);
      return { processed, more: false };
    },
    // Without DEMO_MODE there is nothing to reset, whatever the tenants are marked.
    "reset-demo": async () =>
      env.DEMO_MODE
        ? resetDemo(new Date(), {
            withTenant,
            appUrl: env.NEXT_PUBLIC_APP_URL,
            billing: appBillingDeps()?.billing ?? null,
            storage: uploadStorage(env),
            tidy: tidyTables,
          })
        : { processed: 0, more: false },
  };
}
