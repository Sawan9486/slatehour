import { Button, type ButtonVariant, type PreviewState } from "@/components/ui/button";
import { Checkbox, Fieldset, Radio } from "@/components/ui/choice";
import { ErrorSummary } from "@/components/ui/error-summary";
import { FormProblem } from "@/components/ui/form-problem";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { Calendar } from "@/components/ui/icons";
import { Section, Sub } from "./section";
import { SwitchDemo, TextareaDemo } from "./demos";

const VARIANTS: Array<{ variant: ButtonVariant; label: string; text: string }> = [
  { variant: "primary", label: "Primary", text: "Book this time" },
  { variant: "secondary", label: "Secondary", text: "Add to calendar" },
  { variant: "quiet", label: "Quiet", text: "Change service" },
  { variant: "danger", label: "Danger", text: "Cancel booking" },
];

const STATES = ["Default", "Hover", "Pressed", "Focus", "Disabled", "Loading"] as const;
const PREVIEW: Partial<Record<(typeof STATES)[number], PreviewState>> = {
  Hover: "hover",
  Pressed: "pressed",
  Focus: "focus",
};

export function ButtonsSection() {
  return (
    <Section
      id="buttons"
      note="Primary is filled with the accent (cobalt here, brick or deep teal on tenant pages). One primary per view. Loading swaps the icon for a slowly turning loader (still under reduced motion) and keeps the label, so the button doesn't change width."
    >
      <TableFrame label="Button variants and states">
        <Table density="comfortable">
          <THead>
            <tr>
              <Th>State</Th>
              {VARIANTS.map((v) => (
                <Th key={v.variant}>{v.label}</Th>
              ))}
            </tr>
          </THead>
          <TBody>
            {STATES.map((state) => (
              <Tr key={state}>
                <Td className="text-sm text-ink-muted">{state}</Td>
                {VARIANTS.map((v) => (
                  <Td key={v.variant}>
                    <Button
                      variant={v.variant}
                      preview={PREVIEW[state]}
                      disabled={state === "Disabled"}
                      loading={state === "Loading"}
                      icon={state === "Loading" ? Calendar : undefined}
                    >
                      {v.text}
                    </Button>
                  </Td>
                ))}
              </Tr>
            ))}
          </TBody>
        </Table>
      </TableFrame>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button icon={Calendar}>With icon</Button>
        <Button size="sm" variant="secondary">
          Small, dashboard
        </Button>
        <Button size="sm">Small primary</Button>
      </div>
    </Section>
  );
}

export function FormsSection() {
  return (
    <Section
      id="forms"
      note="Visible labels, errors under the field with an icon and linked by aria-describedby. Input borders use --border-input for 3:1. The required asterisk is the only mark on a form."
    >
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Input id="sg-first" label="First name" required placeholder="Lena" autoComplete="off" />
          <Input
            id="sg-hover"
            label="Last name (hover)"
            preview="hover"
            placeholder="Ortiz"
            autoComplete="off"
          />
          <Input
            id="sg-focus"
            label="Email (focus)"
            preview="focus"
            type="email"
            placeholder="lena.ortiz4@example.com"
            autoComplete="off"
          />
          <Input
            id="sg-filled"
            label="Phone (filled)"
            type="tel"
            defaultValue="(512) 555-0163"
            hint="Optional. We only call about this booking."
            autoComplete="off"
          />
          <Input
            id="sg-error"
            label="Email (error)"
            required
            type="email"
            defaultValue="lena.ortiz@example"
            error="Enter an email address like name@example.com."
            autoComplete="off"
          />
          <Input
            id="sg-disabled"
            label="Business slug (disabled)"
            defaultValue="juniper-row"
            disabled
          />
          <Input
            id="sg-readonly"
            label="Time zone (read-only)"
            defaultValue="America/Chicago"
            readOnly
          />
        </div>
        <div className="flex flex-col gap-6">
          <div className="grid gap-6 sm:grid-cols-2">
            <Input id="sg-price" label="Price" prefix="$" defaultValue="85" inputMode="decimal" />
            <Input
              id="sg-duration"
              label="Duration"
              suffix="min"
              defaultValue="60"
              inputMode="numeric"
            />
            <Input
              id="sg-deposit"
              label="Deposit"
              prefix="$"
              defaultValue="30"
              inputMode="decimal"
              hint="Up to the price."
            />
            <Input
              id="sg-buffer"
              label="Buffer after"
              suffix="min"
              defaultValue="70"
              inputMode="numeric"
              error="Buffers go up to 60 minutes."
            />
          </div>
          <Select
            id="sg-staff"
            label="Staff"
            defaultValue="marisol"
            options={[
              { value: "dana", label: "Dana" },
              { value: "marisol", label: "Marisol" },
              { value: "teo", label: "Teo (no color services)", disabled: true },
            ]}
          />
          <TextareaDemo />
          <div className="grid gap-6 sm:grid-cols-2">
            <Fieldset legend="Reminders">
              <Checkbox id="sg-cb-1" label="Email the day before" />
              <Checkbox id="sg-cb-2" label="Copy to the owner" defaultChecked />
              <Checkbox id="sg-cb-3" label="Focus" preview="focus" />
              <Checkbox id="sg-cb-4" label="Text message (not in this demo)" disabled />
              <Checkbox id="sg-cb-5" label="Disabled, checked" disabled defaultChecked />
            </Fieldset>
            <Fieldset legend="Cancellation window">
              <Radio id="sg-r-1" name="sg-window" label="24 hours" defaultChecked />
              <Radio id="sg-r-2" name="sg-window" label="48 hours" />
              <Radio id="sg-r-3" name="sg-window" label="Focus" preview="focus" />
              <Radio id="sg-r-4" name="sg-window" label="72 hours (Practice plan)" disabled />
              <Radio
                id="sg-r-5"
                name="sg-window-2"
                label="Disabled, checked"
                disabled
                defaultChecked
              />
            </Fieldset>
          </div>
          <Sub title="Switch">
            <SwitchDemo />
          </Sub>
          <Sub title="Error summary">
            <ErrorSummary
              attempt={0}
              errors={[
                { id: "sg-first", message: "Enter your first name." },
                { id: "sg-error", message: "Enter an email address like name@example.com." },
              ]}
            />
            <p className="mt-2 text-xs text-ink-muted">
              At the top of a form after a submit with problems. It takes focus (not here: attempt
              0), and each line moves focus to its field.
            </p>
          </Sub>
          <Sub title="Form problem">
            <FormProblem>Your session ended. Sign in again.</FormProblem>
            <p className="mt-2 text-xs text-ink-muted">
              At the top of a form that was refused as a whole. It takes focus in use, so it is seen
              even when the button is far below.
            </p>
          </Sub>
        </div>
      </div>
    </Section>
  );
}
