// node --require ./scripts/fixed-clock.cjs …  The process's clock starts at FAKE_NOW and runs on
// from there. For screenshots and for looking at a Sunday on a Thursday; never in a deployment.
const RealDate = Date;
const start = RealDate.parse(process.env.FAKE_NOW ?? "");
if (Number.isNaN(start)) throw new Error("FAKE_NOW must be a time, such as 2026-05-14T16:05:00Z.");
const offset = start - RealDate.now();
class FixedDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...args);
  }
  static now() {
    return RealDate.now() + offset;
  }
}
FixedDate.UTC = RealDate.UTC;
FixedDate.parse = RealDate.parse;
globalThis.Date = FixedDate;
