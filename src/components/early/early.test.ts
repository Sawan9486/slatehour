// The kept taps in jsdom: which are kept, when and in what order they are handed over, and that
// none counts twice.
import { EARLY_SCRIPT } from "./script";

const replay = () => (window as unknown as { __early: { replay: () => void } }).__early.replay();
const by = (id: string) => document.getElementById(id)!;
const marked = () => [...document.querySelectorAll("[data-tapped]")].map((e) => e.id);
/** The script decides once the event is over. */
const over = () => new Promise((resolve) => setTimeout(resolve, 5));

let log: string[] = [];
/** From here on the app answers this control, as a hydrated one does. */
const works = (id: string, type = "click") =>
  by(id).addEventListener(type, (e) => {
    e.preventDefault();
    log.push(id);
  });

// Once: its listeners are on the window for good, as on a page.
beforeAll(() => window.eval(EARLY_SCRIPT));
beforeEach(() => {
  log = [];
  document.body.innerHTML = "";
  replay(); // forgets what the last test left: those elements are gone
  document.body.innerHTML = `
    <div id="dana" role="radio" data-early="staff"><span id="inside">Dana</span></div>
    <div id="teo" role="radio" data-early="staff">Teo</div>
    <div id="off" role="radio" data-early="staff" aria-disabled="true">Off</div>
    <div id="ten" role="radio" data-early="when">10:00</div>
    <div id="two" role="radio" data-early="when">2:00</div>
    <button id="other" type="button">Not asked for</button>
    <form id="form" data-early="form"><input name="email" /><button id="send">Send</button></form>`;
});

it("keeps the last tap per name, in the order they came, and hands each over once", async () => {
  for (const id of ["inside", "ten", "teo", "off", "other"]) by(id).click();
  await over();
  expect(marked()).toEqual(["teo", "ten"]);
  for (const id of ["dana", "teo", "ten"]) works(id);
  replay();
  replay();
  expect(log).toEqual(["ten", "teo"]);
  expect(marked()).toEqual([]);
});

it("keeps a tap that never bubbles up, as React stops one on a part that isn't ready", async () => {
  const stop = (e: Event) => e.stopPropagation();
  document.addEventListener("click", stop, true);
  by("ten").click();
  await over();
  expect(marked()).toEqual(["ten"]);
  replay(); // another part of the page is ready, this one isn't: still kept
  expect(marked()).toEqual(["ten"]);
  document.removeEventListener("click", stop, true);
  works("ten");
  replay();
  replay();
  expect(log).toEqual(["ten"]);
  expect(marked()).toEqual([]);
});

it("hands a tap over at once if its control got ready while the tap was being decided", async () => {
  by("ten").click();
  works("ten");
  replay(); // the control's own signal comes first
  await over();
  expect(log).toEqual(["ten"]);
  expect(marked()).toEqual([]);
});

it("leaves alone what the app answered, and lets a newer answer win over a kept tap", async () => {
  works("dana");
  works("form", "submit");
  by("dana").click();
  by("send").click();
  await over();
  replay();
  expect(log).toEqual(["dana", "form"]);

  by("ten").click();
  await over();
  works("ten");
  works("two");
  by("two").click();
  replay();
  await over();
  expect(log).toEqual(["dana", "form", "two"]);
});

it("keeps a form instead of letting the browser send it, with the button pressed", async () => {
  by("send").click();
  await over();
  expect(marked()).toEqual(["form"]);
  const buttons: (string | undefined)[] = [];
  by("form").addEventListener("submit", (e) => {
    e.preventDefault();
    buttons.push((e as SubmitEvent).submitter?.id);
  });
  replay();
  replay();
  expect(buttons).toEqual(["send"]);
});

it("forgets a control that is gone, and keeps the space bar on one that isn't ready", async () => {
  by("ten").click();
  await over();
  by("ten").remove();
  by("two").click();
  await over();
  by("two").removeAttribute("data-early"); // a time that turned out to be taken
  replay();
  expect(marked()).toEqual([]);
  const space = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
  by("teo").dispatchEvent(space);
  expect(space.defaultPrevented).toBe(true); // the page doesn't scroll
  await over();
  expect(marked()).toEqual(["teo"]);
});
