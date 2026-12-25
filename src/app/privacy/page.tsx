import type { Metadata } from "next";
import { PlainPage } from "@/components/site/plain-page";

export const metadata: Metadata = {
  title: "Privacy in this demo",
  description: "What this demo keeps, for how long, and who can see it.",
};

export default function PrivacyPage() {
  return (
    <PlainPage
      title="Privacy in this demo"
      intro="Please use a made-up name and email. The demo works just as well, and then there is nothing of yours to keep."
      sections={[
        {
          heading: "What is kept",
          body: (
            <>
              <p>
                What you type when you book: a name, an email, and a phone number or note if you add
                one. The emails the booking would have sent are kept with it.
              </p>
              <p>Please don&rsquo;t type anything about your health on the clinic&rsquo;s pages.</p>
            </>
          ),
        },
        {
          heading: "Who can see it",
          body: (
            <p>
              Anyone. The owner&rsquo;s demo is open to every visitor, and it shows the
              business&rsquo;s bookings, clients and emails, as a real owner&rsquo;s would.
            </p>
          ),
        },
        {
          heading: "For how long",
          body: (
            <p>
              Both businesses are reset every night. A booking made in the 24 hours before stays
              until the next reset, so nothing you typed is kept for more than two days.
            </p>
          ),
        },
        {
          heading: "Cookies",
          body: (
            <p>
              Only ones the site needs: one that keeps you signed in to the demo for up to 8 hours,
              and one that lets your browser open the booking you just made, for 2 hours. No
              analytics, no advertising, no tracking.
            </p>
          ),
        },
        {
          heading: "Limits and logs",
          body: (
            <p>
              To stop abuse, the demo counts requests per visitor. It keeps a scrambled form of your
              internet address for that, cleared nightly, never the address itself. The hosting
              company keeps its own short-lived request logs.
            </p>
          ),
        },
        {
          heading: "Payments",
          body: (
            <p>
              The payment window belongs to Razorpay, in test mode. Slatehour gives it an invented
              name, email and phone number, never the ones you typed, and never sees a card number.
            </p>
          ),
        },
      ]}
    />
  );
}
