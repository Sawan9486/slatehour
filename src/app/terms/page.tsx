import type { Metadata } from "next";
import { PlainPage } from "@/components/site/plain-page";

export const metadata: Metadata = {
  title: "Demo terms",
  description: "What this demo is, and what it isn't.",
};

export default function TermsPage() {
  return (
    <PlainPage
      title="Demo terms"
      intro="Slatehour is a portfolio project. It works, but it isn't a service you can sign up for."
      sections={[
        {
          heading: "The businesses are made up",
          body: (
            <p>
              Juniper Row Salon and Stonecrop Physical Therapy don&rsquo;t exist. A booking here is
              not an appointment: nobody will be waiting for you. The people, addresses and phone
              numbers are invented too.
            </p>
          ),
        },
        {
          heading: "No payment is real",
          body: (
            <p>
              Deposits and plans go through Razorpay in test mode, which moves no money. Use only
              the test card shown on the page, never your own.
            </p>
          ),
        },
        {
          heading: "No email is sent",
          body: (
            <p>
              Every email the system would send is kept in a demo outbox instead. The
              business&rsquo;s outbox can be opened by anyone who tries the owner&rsquo;s demo.
            </p>
          ),
        },
        {
          heading: "It is shared, and it resets",
          body: (
            <p>
              Everyone uses the same two businesses, so what you type can be seen by the next
              visitor. Please keep it polite and made up. Both businesses go back to the start every
              night; a booking you made in the last day stays one night longer.
            </p>
          ),
        },
        {
          heading: "No promises",
          body: (
            <p>
              The demo is free, comes as it is, and may be slow, change or be switched off at any
              time. Please don&rsquo;t try to break it for others.
            </p>
          ),
        },
      ]}
    />
  );
}
