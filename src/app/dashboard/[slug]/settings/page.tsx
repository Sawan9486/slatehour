import type { Metadata } from "next";
import { connection } from "next/server";
import { env } from "@/env";
import { ImageUpload } from "@/components/dashboard/image-upload";
import { PageHeader } from "@/components/dashboard/page-header";
import { SettingsForm } from "@/components/dashboard/settings-form";
import { withTenant } from "@/lib/db";
import { dashboardAccess } from "@/lib/dashboard/access";
import { loadSettings, NOTICE_CHOICES } from "@/lib/dashboard/settings";
import { formatUsPhone } from "@/lib/phone";
import { IMAGE_RULES } from "@/lib/uploads/image";
import { uploadStorage } from "@/lib/uploads/storage";

export const metadata: Metadata = { title: "Settings" };

type Props = { params: Promise<{ slug: string }> };

const ACCEPT = { logo: ".svg,.png", cover: ".jpg,.jpeg,.png" };

// Settings (PRD F17): what the booking page says about the business, its accent, and the policy
// numbers. Owner only; staff get a 404, like any owner page.
export default async function SettingsPage({ params }: Props) {
  await connection();
  const { slug } = await params;
  const access = await dashboardAccess(slug, `/dashboard/${slug}/settings`, "owner");
  const s = (await withTenant(access.tenantId, (tx) => loadSettings(tx, access.tenantId)))!;
  const uploads = uploadStorage(env) !== null;

  const notices = NOTICE_CHOICES.map((c) => ({ value: String(c.minutes), label: c.label }));
  if (!NOTICE_CHOICES.some((c) => c.minutes === s.minNoticeMinutes)) {
    notices.push({
      value: String(s.minNoticeMinutes),
      label: `${s.minNoticeMinutes} minutes ahead`,
    });
  }

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <PageHeader title="Settings">
        <p className="text-sm text-ink-muted">
          What clients see on{" "}
          <a
            href={`/b/${slug}`}
            className="text-accent underline underline-offset-4 hover:text-accent-deep"
          >
            your booking page
          </a>
          .{env.DEMO_MODE ? " On this demo it all goes back every night." : ""}
        </p>
      </PageHeader>
      <div className="grid gap-12 px-4 py-6 md:px-8 xl:grid-cols-[minmax(0,560px)_minmax(0,400px)] xl:gap-16">
        <SettingsForm
          slug={slug}
          notices={notices}
          values={{
            phone: s.phone ? formatUsPhone(s.phone) : "",
            line1: s.address.line1,
            line2: s.address.line2 ?? "",
            city: s.address.city,
            region: s.address.region,
            postal: s.address.postal,
            intro: s.intro,
            accentHex: s.accentHex,
            cancellationWindowHours: String(s.cancellationWindowHours),
            minNoticeMinutes: String(s.minNoticeMinutes),
            horizonDays: String(s.horizonDays),
          }}
        />
        <section aria-labelledby="st-pictures" className="flex flex-col gap-8">
          <div className="flex flex-col gap-2">
            <h2 id="st-pictures" className="font-display text-xl">
              Pictures
            </h2>
            {uploads ? null : (
              <p className="text-sm">
                Uploads are switched off on this demo, so the logo and cover can&rsquo;t be changed
                here.
              </p>
            )}
          </div>
          {(["logo", "cover"] as const).map((kind) => (
            <ImageUpload
              key={kind}
              slug={slug}
              kind={kind}
              url={kind === "logo" ? s.logoUrl : s.coverUrl}
              rule={`${IMAGE_RULES[kind].label}.`}
              accept={ACCEPT[kind]}
              maxBytes={IMAGE_RULES[kind].maxBytes}
              enabled={uploads}
            />
          ))}
        </section>
      </div>
    </main>
  );
}
