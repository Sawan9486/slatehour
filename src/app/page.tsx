import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { DemoLink } from "@/components/auth/sign-in-forms";
import { SiteFrame } from "@/components/site/site-frame";
import { buttonClasses } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ChevronRight } from "@/components/ui/icons";
import { Keep } from "@/components/ui/keep";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { env } from "@/env";
import { LIST_PRICE_USD_CENTS } from "@/lib/billing/config";
import { NO_OVERLAP_SQL } from "@/lib/booking/no-overlap";
import { PLAN_LIMITS } from "@/lib/dashboard/plans";
import { PLANS } from "@/lib/db/values";
import { formatCents } from "@/lib/money";
import confirmation from "./_home/confirmation.webp";
import { DayPicture } from "./_home/day-picture";
import picker from "./_home/picker.webp";

export const metadata: Metadata = {
  title: { absolute: "Slatehour: an appointment book for small businesses" },
  description:
    "Clients book a free time and pay a deposit online. The owner runs the day from one calendar. A working demo with two fictional businesses.",
};

const link =
  "text-primary underline underline-offset-4 hover:text-primary-deep focus-visible:focus-ring";
const h2 = "font-display text-xl min-[390px]:text-2xl";

const NOTES = [
  {
    title: "Clean-up time",
    text: "Color needs 15 minutes after it. That time is held back, so nobody can book into it.",
  },
  {
    title: "Breaks and days off",
    text: "Close an hour here and it closes on the booking page too.",
  },
  {
    title: "Now",
    text: "The line is the time in the salon's own zone, wherever you are reading it.",
  },
];

const STEPS: { title: string; text: string }[] = [
  {
    title: "They pick a free time.",
    text: "A service, a person or anyone, then a day. Only times that are open are shown.",
  },
  {
    title: "They pay the deposit, if there is one.",
    text: "By card. The booking is confirmed when the payment company says it is paid, not before.",
  },
  {
    title: "They get this card.",
    text: "An email and a calendar file go with it. Its link moves or cancels the booking, within your notice period.",
  },
  {
    title: "They are reminded the day before.",
    text: "No account to make and no app to install.",
  },
];

/** An owner's or staff member's way in: one click in the demo, the sign-in page otherwise. */
function Enter({
  account,
  next,
  className,
  children,
}: {
  account: string;
  next: string;
  className: string;
  children: ReactNode;
}) {
  return env.DEMO_MODE ? (
    <DemoLink account={account} next={next} className={className}>
      {children}
    </DemoLink>
  ) : (
    <a href="/signin" className={className}>
      {children}
    </a>
  );
}

// Slatehour's home (DESIGN.md section 7): a statement and two ways in, the real calendar with
// numbered notes, a booking step by step, the rule against double booking, and the rate card.
// Every picture is a screenshot of the running app.
export default function HomePage() {
  const row =
    "flex min-h-12 items-center justify-between gap-4 border-b border-rule py-4 hover:bg-paper-sunk focus-visible:focus-ring";
  return (
    <SiteFrame>
      <main>
        <section className="mx-auto grid max-w-page gap-x-6 gap-y-12 px-4 pt-8 pb-16 md:px-8 md:pt-16 md:pb-24 lg:grid-cols-12">
          <div className="flex min-w-0 flex-col items-start gap-6 lg:col-span-8">
            <h1 className="font-display text-xl min-[390px]:text-2xl md:text-4xl">
              <span className="block whitespace-nowrap">An appointment book</span>{" "}
              <span className="block whitespace-nowrap">for small businesses</span>
            </h1>
            <p className="max-w-[48ch] text-md md:text-lg">
              Clients book a free time and pay a deposit online. You run the day from one calendar.
              For salons, clinics and studios with 1 to 15 people.
            </p>
            <div className="flex w-full flex-col gap-3 pt-2 sm:w-auto sm:flex-row">
              <Link href="/b/juniper-row" className={buttonClasses("primary", "md")}>
                Book as a client
              </Link>
              <Enter
                account="dana"
                next="/dashboard/juniper-row"
                className={buttonClasses("secondary", "md")}
              >
                Open the owner&rsquo;s demo
              </Enter>
            </div>
            <p className="max-w-prose text-sm text-ink-muted">
              Both open Juniper Row, a made-up hair salon. No sign-up, no real payments. Or see{" "}
              <Link href="/b/stonecrop" className={link}>
                Stonecrop, a physical therapy clinic
              </Link>
              , on the same system.
            </p>
          </div>
          <div className="min-w-0 lg:col-span-4">
            <div className="mx-auto max-w-[320px] border border-rule lg:mr-0">
              <Image
                src={picker}
                alt="Juniper Row's booking page on a phone: who to see, the next days, and the free times on Thursday, May 14, with 2:00 PM chosen."
                sizes="320px"
                priority
                className="h-auto w-full"
              />
            </div>
          </div>
        </section>

        <section aria-labelledby="day" className="border-y border-rule bg-paper-sunk">
          <div className="mx-auto grid max-w-page gap-8 px-4 py-12 md:grid-cols-[200px_minmax(0,1fr)] md:px-8 md:py-16 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10">
            <div className="flex flex-col gap-6 max-md:contents">
              <h2 id="day" className={h2}>
                The day, <Keep>on one page</Keep>
              </h2>
              <ol className="flex flex-col gap-5 max-md:order-last">
                {NOTES.map((n, i) => (
                  <li key={n.title} className="grid grid-cols-[24px_1fr] gap-3 text-sm">
                    <span
                      aria-hidden="true"
                      className="num flex size-6 items-center justify-center bg-ink text-xs font-medium text-on-dark"
                    >
                      {i + 1}
                    </span>
                    <span>
                      <span className="block font-medium">{n.title}</span>
                      <span className="text-ink-muted">{n.text}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <DayPicture />
          </div>
        </section>

        <section
          aria-labelledby="booking"
          className="mx-auto grid max-w-page gap-x-6 gap-y-10 px-4 py-16 md:grid-cols-12 md:px-8 md:py-24"
        >
          <div className="max-md:order-last md:col-span-5 lg:col-span-4">
            <Image
              src={confirmation}
              alt="The card a client gets: a men's cut with Dana, confirmed, with Add to calendar and Manage booking."
              sizes="(min-width: 768px) 360px, 100vw"
              className="h-auto w-full max-w-[360px] shadow-1"
            />
          </div>
          <div className="flex flex-col gap-8 md:col-span-7 lg:col-span-6 lg:col-start-6">
            <h2 id="booking" className={h2}>
              What happens <Keep>when someone books</Keep>
            </h2>
            <ol className="flex flex-col border-t border-rule">
              {STEPS.map((s, i) => (
                <li
                  key={s.title}
                  className="grid grid-cols-[32px_1fr] gap-x-4 border-b border-rule py-4"
                >
                  <span aria-hidden="true" className="num font-display text-xl text-ink-muted">
                    {i + 1}
                  </span>
                  <span>
                    <span className="block font-medium">{s.title}</span>
                    <span className="text-ink-muted">{s.text}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="overlap" className="border-t border-rule">
          <div className="mx-auto grid max-w-page gap-8 px-4 py-16 md:px-8 lg:grid-cols-2 lg:gap-16">
            <div className="flex max-w-prose flex-col gap-4">
              <h2 id="overlap" className={h2}>
                Two people can&rsquo;t take <Keep>the same time</Keep>
              </h2>
              <p>
                Most booking systems check the calendar, then save. Two clients who press the button
                together can both pass the check. Here the rule is in the database: for one person,
                two bookings may not overlap, clean-up time included.
              </p>
              <p>
                The second client is told the time was just taken and offered the three nearest
                ones. A test sends ten requests for one slot at the same moment; one gets it.
              </p>
            </div>
            <figure className="flex min-w-0 flex-col gap-3">
              <pre
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrolls sideways on a phone
                tabIndex={0}
                aria-label="The database rule, in SQL"
                className="overflow-x-auto border-l-3 border-primary bg-paper-raised p-5 font-mono text-sm leading-6"
              >
                {NO_OVERLAP_SQL}
              </pre>
              <figcaption className="text-sm text-ink-muted">
                The rule as it stands in the project&rsquo;s Postgres database.
              </figcaption>
            </figure>
          </div>
        </section>

        <section id="prices" aria-labelledby="prices-h" className="border-t border-rule">
          <div className="mx-auto flex max-w-page flex-col gap-6 px-4 py-16 md:px-8">
            <h2 id="prices-h" className={h2}>
              Prices
            </h2>
            {/* On a phone a ruled list: in a table the price would be off the edge. */}
            <ul aria-label="Prices" className="border-t border-rule md:hidden">
              {PLANS.map((plan) => {
                const p = PLAN_LIMITS[plan];
                return (
                  <li key={plan} className="border-b border-rule py-4">
                    <p className="flex items-baseline justify-between gap-4">
                      <span className="font-display text-lg">{p.label}</span>
                      <span className="num text-md font-medium">
                        {formatCents(LIST_PRICE_USD_CENTS[plan])}{" "}
                        <span className="text-sm font-normal text-ink-muted">a month</span>
                      </span>
                    </p>
                    <p className="text-sm text-ink-muted">
                      {p.staff === 1 ? "1 person" : `Up to ${p.staff} staff`}
                      {p.deposits ? ", deposits" : ""}
                      {p.reminders ? ", reminders" : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
            <TableFrame label="Prices" className="hidden md:block">
              <Table density="comfortable">
                <THead>
                  <tr>
                    <Th>Plan</Th>
                    <Th>Staff</Th>
                    <Th>Deposits</Th>
                    <Th>Reminders</Th>
                    <Th numeric>A month</Th>
                  </tr>
                </THead>
                <TBody>
                  {PLANS.map((plan) => {
                    const p = PLAN_LIMITS[plan];
                    return (
                      <Tr key={plan}>
                        <Td className="font-display text-lg">{p.label}</Td>
                        <Td className="whitespace-nowrap">
                          {p.staff === 1 ? "1" : `up to ${p.staff}`}
                        </Td>
                        <Td>{p.deposits ? "Yes" : "No"}</Td>
                        <Td>{p.reminders ? "Yes" : "No"}</Td>
                        <Td numeric className="text-md font-medium">
                          {formatCents(LIST_PRICE_USD_CENTS[plan])}
                        </Td>
                      </Tr>
                    );
                  })}
                </TBody>
              </Table>
            </TableFrame>
            <p className="max-w-prose text-sm text-ink-muted">
              Every plan has the booking page, the calendar and email confirmations. These are the
              demo&rsquo;s prices: checkout runs in test mode and no real money is taken.
            </p>
          </div>
        </section>

        <section aria-labelledby="look" className="mx-auto max-w-page px-4 md:px-8">
          <div className="grid gap-x-6 gap-y-4 border-t border-border-input pt-10 lg:grid-cols-12">
            <h2 id="look" className={`${h2} lg:col-span-4`}>
              Look around
            </h2>
            <ul className="border-t border-rule lg:col-span-8">
              <li>
                <Link href="/b/juniper-row" className={row}>
                  <span>
                    <span className="block font-medium">Book a haircut</span>
                    <span className="text-sm text-ink-muted">As a client, on your phone</span>
                  </span>
                  <Icon icon={ChevronRight} />
                </Link>
              </li>
              <li>
                <Enter account="dana" next="/dashboard/juniper-row" className={row}>
                  <span>
                    <span className="block font-medium">Run the salon for a day</span>
                    <span className="text-sm text-ink-muted">
                      As Dana, the owner: calendar, stats, billing and every email
                    </span>
                  </span>
                  <Icon icon={ChevronRight} />
                </Enter>
              </li>
              <li>
                <Enter account="marisol" next="/dashboard/juniper-row" className={row}>
                  <span>
                    <span className="block font-medium">See only your own column</span>
                    <span className="text-sm text-ink-muted">As Marisol, a stylist</span>
                  </span>
                  <Icon icon={ChevronRight} />
                </Enter>
              </li>
              <li>
                <Link href="/b/stonecrop" className={row}>
                  <span>
                    <span className="block font-medium">Visit the clinic</span>
                    <span className="text-sm text-ink-muted">
                      A second business on the same system, with its own page and rules
                    </span>
                  </span>
                  <Icon icon={ChevronRight} />
                </Link>
              </li>
            </ul>
          </div>
        </section>
      </main>
    </SiteFrame>
  );
}
