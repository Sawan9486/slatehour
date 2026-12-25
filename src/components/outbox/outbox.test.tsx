import { Address } from "./address";
import { text } from "../../../tests/dom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AttachmentCard, IcsSummary } from "./attachment";
import { DeliveryStrip, EmailHeader } from "./email-header";
import { EmailFrame } from "./email-frame";
import { JobLine } from "./job-line";
import { OutboxRow } from "./outbox-row";

describe("OutboxRow", () => {
  it("is a link named by its content, with the attachment and kind", () => {
    render(
      <OutboxRow
        time="10:42"
        recipient="Hye-jin Park"
        subject="Your appointment"
        kind="confirmed"
        hasIcs
        href="#x"
        selected
      />,
    );
    const link = screen.getByRole("link", {
      name: /10:42.*Hye-jin Park.*Your appointment.*Has calendar attachment.*Confirmed/,
    });
    expect(link.getAttribute("aria-current")).toBe("true");
  });
});

describe("EmailHeader and DeliveryStrip", () => {
  it("lists the letter fields and says plainly that nothing was sent", () => {
    render(
      <>
        <EmailHeader
          from="Juniper Row Salon"
          to="Hye-jin Park"
          date="Tue"
          subject="Hi"
          attachment="appointment.ics"
        />
        <DeliveryStrip delivery="outbox" wouldGoTo="hye-jin.park@example.com" />
        <DeliveryStrip delivery="owner_copy" wouldGoTo="hye-jin.park@example.com" />
      </>,
    );
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual([
      "From",
      "To",
      "Date",
      "Subject",
      "Attachment",
    ]);
    expect(screen.getByText(/Not sent: demo outbox only/)).toBeTruthy();
    expect(screen.getByText(/Copy sent to the developer's inbox/)).toBeTruthy();
  });
});

describe("EmailFrame", () => {
  it("sandboxes the HTML (no scripts, no same-origin) and switches to plain text", async () => {
    render(<EmailFrame title="Email: Your appointment" html="<p>Hi</p>" text="Hi there" />);
    const frame = screen.getByTitle("Email: Your appointment");
    expect(frame.getAttribute("sandbox")).toBe("");
    await userEvent.click(screen.getByRole("button", { name: "Plain text" }));
    expect(screen.getByText("Hi there")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Plain text" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("shows a loading status", () => {
    render(<EmailFrame title="x" html="" text="" loading />);
    expect(screen.getByRole("status", { name: "Loading email" })).toBeTruthy();
  });
});

describe("AttachmentCard and IcsSummary", () => {
  it("offers the download and shows the sequence change", () => {
    render(
      <>
        <AttachmentCard name="appointment.ics" sizeBytes={1214} href="/api/outbox/1/ics" />
        <IcsSummary
          method="REQUEST"
          uid="a@slatehour"
          sequence={1}
          previousSequence={0}
          starts="s"
          ends="e"
          location="l"
        />
      </>,
    );
    expect(screen.getByRole("link", { name: "Download" }).getAttribute("download")).toBe(
      "appointment.ics",
    );
    expect(screen.getByText("1.2 KB")).toBeTruthy();
    expect(screen.getByRole("table", { name: "What's inside" })).toBeTruthy();
    expect(text(screen.getByRole("rowheader", { name: "Sequence" }).nextElementSibling)).toContain(
      "1 (was 0)",
    );
  });
});

describe("JobLine", () => {
  it("covers recent, late and never ran", () => {
    render(
      <>
        <JobLine job="Reminders" state="recent" ranAgo="14 min ago" detail="3 sent" />
        <JobLine job="Expire holds" state="late" ranAgo="3 h ago" helpHref="#help" />
        <JobLine job="Reset demo" state="never" />
      </>,
    );
    expect(screen.getByText(/Reminders ran 14 min ago · 3 sent/)).toBeTruthy();
    expect(screen.getByText(/Schedule may be paused/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "How to restart it" }).getAttribute("href")).toBe(
      "#help",
    );
    expect(screen.getByText("Reset demo: not run yet")).toBeTruthy();
  });
});

describe("Address", () => {
  it("keeps the text whole and offers breaks only before @ and dots", () => {
    const { container } = render(
      <p>
        <Address text="Hye-jin Park <hye-jin.park@example.com>" />
      </p>,
    );
    expect(text(container)).toBe("Hye-jin Park <hye-jin.park@example.com>");
    const pieces = [...container.querySelectorAll("span")].map((s) => s.textContent);
    expect(pieces).toEqual(["Hye-jin", "Park", "<hye-jin", ".park", "@example", ".com>"]);
    expect(container.querySelectorAll("wbr")).toHaveLength(3);
  });
});
