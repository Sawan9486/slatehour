import { cn } from "@/lib/cn";
import { PageShape } from "@/components/dashboard/page-skeleton";
import { OutboxRow } from "@/components/outbox/outbox-row";
import { ServiceRow } from "@/components/booking/service-row";
import { BookingPaused } from "@/components/booking/booking-paused";
import { PastDueBanner } from "@/components/dashboard/past-due-banner";
import { Banner } from "@/components/ui/banner";
import { Button, buttonClasses } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { DialogSurface } from "@/components/ui/dialog";
import { EmptyState, NotFoundBlock } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import * as icons from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ToastCard } from "@/components/ui/toast";
import { Section, Sub } from "./section";
import { DialogDemo, ToastDemo, ErrorDemo } from "./demos";

export function FeedbackSection() {
  return (
    <Section
      id="feedback"
      note="Every message says what happened and what to do next. Toasts leave after 5 seconds and pause while hovered or focused. Skeletons are still shapes of the content they stand in for: no shimmer."
    >
      <div className="flex flex-col gap-12">
        <div className="grid gap-8 lg:grid-cols-2">
          <Sub title="Toasts">
            <div className="flex flex-col gap-3">
              <ToastCard tone="success">Booking marked completed.</ToastCard>
              <ToastCard tone="error">
                Couldn&apos;t save the break. It overlaps another one on Tuesday.
              </ToastCard>
              <ToastDemo />
            </div>
          </Sub>
          <Sub title="Dialog">
            <div className="flex flex-col gap-4 bg-paper-sunk p-4">
              <DialogSurface
                title="Cancel this appointment?"
                footer={
                  <>
                    <Button variant="secondary">Keep it</Button>
                    <Button variant="danger" loading>
                      Cancel appointment
                    </Button>
                  </>
                }
              >
                <p className="text-ink-muted">
                  Submitting: the button is busy and the label stays.
                </p>
              </DialogSurface>
              <DialogSurface
                title="Add time off"
                footer={
                  <>
                    <Button variant="secondary">Back</Button>
                    <Button>Save anyway</Button>
                  </>
                }
              >
                <p role="note" className="flex flex-col gap-1 bg-warning-wash px-3 py-2 text-sm">
                  <span className="font-medium">This overlaps 2 bookings.</span>
                  <span>
                    Aaron Whitfield at 2:00 PM and Priyanka Rao at 3:00 PM. They won&apos;t be
                    canceled.
                  </span>
                </p>
              </DialogSurface>
            </div>
            <div className="mt-4">
              <DialogDemo />
            </div>
          </Sub>
        </div>

        <Sub title="Banners">
          <div className="flex flex-col gap-3">
            <Banner kind="demo">
              Demo with fictional businesses. No real payments. Emails go to the demo outbox, not to
              inboxes.
            </Banner>
            <PastDueBanner
              due={{ state: "grace", pausesAt: new Date("2026-05-19T17:00:00Z") }}
              zone="America/Chicago"
              billingHref="#feedback"
              owner
            />
            <PastDueBanner
              due={{ state: "paused", pausedAt: new Date("2026-05-19T17:00:00Z") }}
              zone="America/Chicago"
              billingHref="#feedback"
              owner={false}
            />
            <BookingPaused phone="+15125550147" headingLevel="h3" />
          </div>
        </Sub>

        <div className="grid gap-8 lg:grid-cols-2">
          <Sub title="Empty states">
            <div className="flex flex-col gap-8">
              <EmptyState
                title="No emails yet."
                action={
                  <a href="#outbox" className={buttonClasses("secondary", "sm")}>
                    Open the booking page
                  </a>
                }
              >
                Book an appointment and the confirmation will appear here.
              </EmptyState>
              <EmptyState title="Nothing booked for Tuesday." ruled={false}>
                Click an empty time in the calendar to add a booking.
              </EmptyState>
            </div>
          </Sub>
          <Sub title="Skeletons">
            <LoadingRegion label="Loading times" className="flex flex-col gap-4">
              <Skeleton className="h-4 w-24" />
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="h-12" />
                ))}
              </div>
              <div className="flex gap-1 pt-4">
                {Array.from({ length: 7 }, (_, i) => (
                  <Skeleton key={i} className="h-20 w-12" />
                ))}
              </div>
            </LoadingRegion>
          </Sub>
        </div>

        <Sub title="Dashboard pages while they load, only when that takes longer than 0.4 seconds">
          <div className="grid gap-8 md:grid-cols-2">
            {(["table", "calendar", "stats"] as const).map((shape) => (
              <LoadingRegion
                key={shape}
                label={`Loading, ${shape}`}
                className={cn("flex min-w-0 flex-col gap-4", shape === "stats" && "md:col-span-2")}
              >
                <PageShape shape={shape} />
              </LoadingRegion>
            ))}
          </div>
        </Sub>

        <Sub title="A page that failed">
          <ErrorDemo />
        </Sub>

        <Sub title="404">
          <div className="border border-rule bg-paper p-6 md:p-10">
            <NotFoundBlock
              links={
                <>
                  <a
                    href="#feedback"
                    className="inline-flex min-h-12 items-center text-primary underline underline-offset-4 md:min-h-10"
                  >
                    Slatehour home
                  </a>
                  <a
                    href="#feedback"
                    className="inline-flex min-h-12 items-center text-primary underline underline-offset-4 md:min-h-10"
                  >
                    Juniper Row Salon
                  </a>
                  <a
                    href="#feedback"
                    className="inline-flex min-h-12 items-center text-primary underline underline-offset-4 md:min-h-10"
                  >
                    Stonecrop Physical Therapy
                  </a>
                </>
              }
            />
          </div>
        </Sub>
      </div>
    </Section>
  );
}

const ICON_LIST: Array<[string, keyof typeof icons]> = [
  ["calendar", "Calendar"],
  ["clock", "Clock"],
  ["map-pin", "MapPin"],
  ["phone", "Phone"],
  ["chevron-left", "ChevronLeft"],
  ["chevron-right", "ChevronRight"],
  ["chevron-down", "ChevronDown"],
  ["check", "Check"],
  ["x", "X"],
  ["triangle-alert", "TriangleAlert"],
  ["info", "Info"],
  ["credit-card", "CreditCard"],
  ["user", "User"],
  ["users", "Users"],
  ["settings", "Settings"],
  ["log-out", "LogOut"],
  ["mail", "Mail"],
  ["paperclip", "Paperclip"],
  ["download", "Download"],
  ["search", "Search"],
  ["arrow-up", "ArrowUp"],
  ["arrow-down", "ArrowDown"],
  ["minus", "Minus"],
  ["loader-circle", "LoaderCircle"],
];

export function IconsSection() {
  return (
    <Section
      id="icons"
      note="Lucide only, stroke 1.5, in currentColor. 16px in the dashboard, 20px on booking pages. Rendered through one Icon component; ESLint blocks importing Lucide anywhere else."
    >
      <ul className="grid grid-cols-2 border-t border-l border-rule sm:grid-cols-4 lg:grid-cols-6">
        {ICON_LIST.map(([name, key]) => (
          <li key={name} className="flex items-center gap-3 border-r border-b border-rule p-3">
            <Icon icon={icons[key]} size={16} />
            <Icon icon={icons[key]} size={20} />
            <span className="font-mono text-xs text-ink-muted">{name}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function FocusSection() {
  return (
    <Section
      id="focus"
      note="Focus is forced on below to check the ring: 2px in the accent (primary here), 2px offset, on every interactive element. Tab through any section to see the real thing."
    >
      <div className="grid gap-8 md:grid-cols-2">
        <div className="flex flex-wrap items-start gap-4">
          <Button preview="focus">Primary</Button>
          <Button variant="secondary" preview="focus">
            Secondary
          </Button>
          <Button variant="quiet" preview="focus">
            Quiet
          </Button>
          <Button variant="danger" preview="focus">
            Danger
          </Button>
        </div>
        <Input
          id="sg-focus-2"
          label="Search clients"
          preview="focus"
          placeholder="Name or email"
          autoComplete="off"
        />
        <div className="tenant-juniper-row">
          <ServiceRow
            name="Women's cut and style"
            durationMin={60}
            priceCents={8500}
            href="#focus"
            preview="focus"
          />
          <p className="mt-2 text-xs text-ink-muted">
            On a Juniper Row page the ring is brick; in the side menu it is amber.
          </p>
        </div>
        <div>
          <OutboxRow
            time="10:42"
            recipient="Hye-jin Park"
            subject="Your appointment at Juniper Row, Thu, May 14, 10:30 AM"
            kind="confirmed"
            hasIcs
            href="#focus"
            preview="focus"
          />
          <Checkbox id="sg-focus-cb" label="Email the day before" preview="focus" />
        </div>
        <div className="max-w-form">
          <Switch id="sg-focus-sw" label="Take deposits online" preview="focus" defaultChecked />
        </div>
      </div>
    </Section>
  );
}
