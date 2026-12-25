import { buttonClasses } from "@/components/ui/button";

export type ChangeState =
  | { kind: "open"; untilLabel: string }
  | { kind: "call"; policyLine: string; phone: string | null; phoneLabel: string }
  | { kind: "past" }
  | { kind: "canceled"; bookAgainHref: string };

/**
 * The manage page's "Change or cancel" (PRD F8.3): the two actions until the window closes;
 * after that, the policy and the phone number set large, since calling is the only way left.
 */
export function ChangeOrCancel({
  state,
  managePath,
  id = "change",
}: {
  state: ChangeState;
  managePath: string;
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-4 border-t border-rule pt-6"
    >
      <h2 id={`${id}-title`} className="font-display text-xl">
        Change or cancel
      </h2>
      {state.kind === "open" ? (
        <>
          <p>
            You can change or cancel online until <span className="num">{state.untilLabel}</span>.
          </p>
          <div className="flex flex-wrap gap-3">
            <a href={`${managePath}/reschedule`} className={buttonClasses("secondary", "md")}>
              Reschedule
            </a>
            <a href={`${managePath}/cancel`} className={buttonClasses("quiet", "md")}>
              Cancel appointment
            </a>
          </div>
        </>
      ) : state.kind === "call" ? (
        <>
          <p>{state.policyLine}</p>
          {state.phone ? (
            <a
              href={`tel:${state.phone}`}
              className="num self-start font-display text-3xl text-accent hover:text-accent-deep"
            >
              {state.phoneLabel}
            </a>
          ) : null}
        </>
      ) : state.kind === "past" ? (
        <p>This appointment has passed.</p>
      ) : (
        <p>
          Nothing left to change.{" "}
          <a href={state.bookAgainHref} className="text-accent underline underline-offset-4">
            Book a new appointment
          </a>
        </p>
      )}
    </section>
  );
}
