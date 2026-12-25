// The kept taps in jsdom: which are kept, in what order they are handed over, and which are not.
import { EARLY_SCRIPT, replayEarlyTaps, type EarlyTap } from "./script";

const kept = () => (window as unknown as { __early: EarlyTap[] }).__early;
const by = (id: string) => document.getElementById(id)!;

// Once: its listeners are on the window for good, as on a page.
beforeAll(() => window.eval(EARLY_SCRIPT));
beforeEach(() => {
  kept().splice(0);
  document.body.innerHTML = `
    <div id="dana" role="radio" data-early="staff"><span id="inside">Dana</span></div>
    <div id="teo" role="radio" data-early="staff">Teo</div>
    <div id="off" role="radio" data-early="staff" aria-disabled="true">Off</div>
    <div id="ten" role="radio" data-early="when">10:00</div>
    <button id="other" type="button">Not asked for</button>
    <form id="form" data-early="form"><input name="email" /><button id="send">Send</button></form>`;
});

it("keeps the last tap per name, in the order they came, and marks it", () => {
  by("inside").click();
  by("ten").click();
  by("teo").click();
  by("off").click();
  by("other").click();
  expect(kept().map((k) => k.el.id)).toEqual(["ten", "teo"]);
  expect([...document.querySelectorAll("[data-tapped]")].map((e) => e.id)).toEqual(["teo", "ten"]);
});

it("hands them over once, in order, and skips what is gone", () => {
  by("dana").click();
  by("ten").click();
  const answered: string[] = [];
  for (const id of ["dana", "ten"]) {
    by(id).addEventListener("click", (e) => {
      e.preventDefault();
      answered.push(id);
    });
  }
  replayEarlyTaps(kept());
  replayEarlyTaps(kept());
  expect(answered).toEqual(["dana", "ten"]);
  expect(document.querySelector("[data-tapped]")).toBeNull();

  by("teo").click();
  by("teo").remove();
  expect(kept()).toHaveLength(1);
  expect(() => replayEarlyTaps(kept())).not.toThrow();
});

it("leaves alone what the app answered itself", () => {
  by("dana").addEventListener("click", (e) => e.preventDefault());
  by("form").addEventListener("submit", (e) => e.preventDefault());
  by("dana").click();
  by("send").click();
  expect(kept()).toHaveLength(0);
});

it("keeps a form instead of letting the browser send it, with the button pressed", () => {
  by("send").click();
  expect(kept()).toHaveLength(1);
  const buttons: (string | undefined)[] = [];
  by("form").addEventListener("submit", (e) => {
    e.preventDefault();
    buttons.push((e as SubmitEvent).submitter?.id);
  });
  replayEarlyTaps(kept());
  expect(buttons).toEqual(["send"]);
});
