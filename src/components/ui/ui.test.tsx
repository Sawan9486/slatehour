import { hasDescription, hasName, isChecked, isDisabled, text } from "../../../tests/dom";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Badge, BookingStatusBadge, DepositBadge, EmailKindBadge } from "./badge";
import { Banner } from "./banner";
import { Button } from "./button";
import { Checkbox, Fieldset, Radio } from "./choice";
import { Dialog, DialogCancel } from "./dialog";
import { EmptyState, NotFoundBlock } from "./empty-state";
import { Input } from "./input";
import { Select } from "./select";
import { LoadingRegion, Skeleton } from "./skeleton";
import { Switch } from "./switch";
import { EmptyRow, SkeletonRows, Table, TableFrame, TBody, Td, Th, THead, Tr } from "./table";
import { Textarea } from "./textarea";
import { ToastProvider, useToast } from "./toast";
import { Calendar } from "./icons";
import { Keep, keepTail } from "./keep";

describe("Button", () => {
  it("is named by its label, with the icon hidden", () => {
    render(<Button icon={Calendar}>Add to calendar</Button>);
    expect(isDisabled(screen.getByRole("button", { name: "Add to calendar" }))).toBe(false);
  });

  it("loading keeps the label, is busy and can't be pressed", () => {
    render(<Button loading>Pay $30 deposit</Button>);
    const b = screen.getByRole("button", { name: /Pay \$30 deposit/ });
    expect(isDisabled(b)).toBe(true);
    expect(b.getAttribute("aria-busy")).toBe("true");
    expect(hasName(b, "Pay $30 deposit, working")).toBe(true);
  });

  it("disabled and preview states come from props", () => {
    render(
      <>
        <Button disabled>Off</Button>
        <Button preview="focus">Focused</Button>
      </>,
    );
    expect(isDisabled(screen.getByRole("button", { name: "Off" }))).toBe(true);
    expect(screen.getByRole("button", { name: "Focused" }).getAttribute("data-preview")).toBe(
      "focus",
    );
  });
});

describe("Input", () => {
  it("links label, hint and error, and marks it invalid", () => {
    render(
      <Input
        id="email"
        label="Email"
        required
        hint="We send the booking here."
        error="Enter an email address."
      />,
    );
    const input = screen.getByRole("textbox", { name: /Email/ });
    expect((input as HTMLInputElement).required).toBe(true);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(hasDescription(input, "Enter an email address. We send the booking here.")).toBe(true);
  });

  it("supports prefix, suffix, disabled and read-only", () => {
    render(
      <>
        <Input id="price" label="Price" prefix="$" defaultValue="85" />
        <Input id="dur" label="Duration" suffix="min" defaultValue="60" disabled />
        <Input id="tz" label="Time zone" defaultValue="America/Chicago" readOnly />
      </>,
    );
    expect((screen.getByRole("textbox", { name: "Price" }) as HTMLInputElement).value).toBe("85");
    expect(isDisabled(screen.getByRole("textbox", { name: "Duration" }))).toBe(true);
    expect(screen.getByRole("textbox", { name: "Time zone" }).hasAttribute("readonly")).toBe(true);
  });
});

describe("Textarea", () => {
  it("counts characters as you type", async () => {
    render(
      <Textarea
        id="note"
        label="Note"
        maxLength={280}
        hint="Please don't include medical details."
      />,
    );
    const box = screen.getByRole("textbox", { name: "Note" });
    await userEvent.type(box, "Hello");
    expect(screen.getByText("5 / 280")).toBeTruthy();
    expect(hasDescription(box, /Please don't include medical details\. 5 \/ 280/)).toBe(true);
  });
});

describe("Select", () => {
  it("is a labelled native combobox with a disabled option", () => {
    render(
      <Select
        id="staff"
        label="Staff"
        options={[
          { value: "dana", label: "Dana" },
          { value: "jules", label: "Jules", disabled: true },
        ]}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Staff" });
    expect(isDisabled(within(select).getByRole("option", { name: "Jules" }))).toBe(true);
  });
});

describe("Checkbox, Radio, Switch", () => {
  it("are named by their labels and toggle", async () => {
    render(
      <>
        <Fieldset legend="Reminders">
          <Checkbox id="c1" label="Email the day before" />
        </Fieldset>
        <Radio id="r1" name="w" label="24 hours" defaultChecked />
        <Radio id="r2" name="w" label="48 hours" />
        <Switch id="s1" label="Take deposits online" />
      </>,
    );
    const cb = screen.getByRole("checkbox", { name: "Email the day before" });
    await userEvent.click(cb);
    expect(isChecked(cb)).toBe(true);
    await userEvent.click(screen.getByRole("radio", { name: "48 hours" }));
    expect(isChecked(screen.getByRole("radio", { name: "24 hours" }))).toBe(false);
    const sw = screen.getByRole("switch", { name: "Take deposits online" });
    await userEvent.click(sw);
    expect(isChecked(sw)).toBe(true);
    expect(screen.getByRole("group", { name: "Reminders" })).toBeTruthy();
  });
});

describe("Badges", () => {
  it("always carry a word, including Refund due", () => {
    render(
      <>
        <Badge tone="info">Info</Badge>
        <BookingStatusBadge status="no_show" />
        <DepositBadge status="refund_due" />
        <DepositBadge status="none" />
        <EmailKindBadge kind="manage_links" />
      </>,
    );
    for (const word of ["Info", "No-show", "Refund due", "No deposit", "Manage links"]) {
      expect(screen.getByText(word)).toBeTruthy();
    }
  });
});

describe("Table", () => {
  it("scrolls in a named, focusable region and shows empty and loading rows", () => {
    render(
      <TableFrame label="Bookings">
        <Table>
          <THead>
            <tr>
              <Th>Client</Th>
            </tr>
          </THead>
          <TBody>
            <Tr selected>
              <Td>Lena Ortiz</Td>
            </Tr>
            <EmptyRow colSpan={1}>No bookings.</EmptyRow>
            <SkeletonRows columns={1} rows={2} />
          </TBody>
        </Table>
      </TableFrame>,
    );
    const region = screen.getByRole("region", { name: "Bookings" });
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(screen.getByRole("columnheader", { name: "Client" })).toBeTruthy();
    expect(screen.getByRole("row", { name: "Lena Ortiz" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(screen.getByText("No bookings.")).toBeTruthy();
  });
});

describe("Dialog", () => {
  it("opens with its title as the name and closes from Keep it", async () => {
    render(
      <Dialog
        trigger={<Button>Open</Button>}
        title="Cancel this appointment?"
        description="Your deposit is refunded in full."
        error="Nothing was canceled."
        footer={<DialogCancel />}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const dialog = screen.getByRole("dialog", { name: "Cancel this appointment?" });
    expect(hasDescription(dialog, "Your deposit is refunded in full.")).toBe(true);
    expect(text(within(dialog).getByRole("alert"))).toContain("Nothing was canceled.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

function ToastTrigger() {
  const toast = useToast();
  return <Button onClick={() => toast("success", "Booking marked completed.")}>Go</Button>;
}

describe("Toast", () => {
  it("announces the message with a labelled icon", async () => {
    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(await screen.findAllByText("Booking marked completed.")).not.toHaveLength(0);
    expect(screen.getByRole("img", { name: "Done" })).toBeTruthy();
  });
});

describe("Banner, Skeleton, EmptyState, 404", () => {
  it("have names and text", () => {
    render(
      <>
        <Banner kind="demo">Demo with fictional businesses.</Banner>
        <Banner kind="paused">Online booking is paused.</Banner>
        <LoadingRegion label="Loading times">
          <Skeleton className="h-4" />
        </LoadingRegion>
        <EmptyState title="No emails yet.">Book an appointment.</EmptyState>
        <NotFoundBlock links={<a href="#home">Home</a>} />
      </>,
    );
    expect(text(screen.getByRole("note", { name: "Demo" }))).toContain(
      "Demo with fictional businesses.",
    );
    expect(screen.getByRole("alert", { name: "Booking paused" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading times" })).toBeTruthy();
    expect(screen.getByText("No emails yet.")).toBeTruthy();
    // Keep holds "in the book." on one line, so the text spans two nodes.
    expect(
      screen.getByText(
        (_, el) => el?.tagName === "P" && el.textContent === "This page isn't in the book.",
      ),
    ).toBeTruthy();
  });
});

describe("Keep and keepTail (the heading rule)", () => {
  it("hold the last words of a heading on one line and leave its text as it was", () => {
    const { container } = render(
      <>
        <h1>{keepTail("Stonecrop Physical Therapy")}</h1>
        <h2>{keepTail("Tuesday, December 29")}</h2>
        <h3>{keepTail("Juniper Row")}</h3>
        <p>
          Cancel <Keep>this appointment?</Keep>
        </p>
      </>,
    );
    const [h1, h2, h3, p] = ["h1", "h2", "h3", "p"].map((t) => container.querySelector(t)!);
    expect(h1!.textContent).toBe("Stonecrop Physical Therapy");
    expect(h1!.querySelector(".whitespace-nowrap")!.textContent).toBe("Physical Therapy");
    expect(h2!.querySelector(".whitespace-nowrap")!.textContent).toBe("December 29");
    expect(h3!.innerHTML).toBe("Juniper Row");
    expect(p!.querySelector(".whitespace-nowrap")!.textContent).toBe("this appointment?");
    expect(
      screen.getByRole("heading", { level: 1, name: "Stonecrop Physical Therapy" }),
    ).toBeTruthy();
  });
});
