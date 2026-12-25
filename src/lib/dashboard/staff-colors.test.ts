import { staffColors } from "./staff-colors";

const at = (day: number) => new Date(Date.UTC(2026, 0, day));
const p = (id: string, day: number, sortOrder: number) => ({ id, createdAt: at(day), sortOrder });

describe("staffColors", () => {
  it("follows when people were added, then their order, whatever order they arrive in", () => {
    const team = [p("dana", 1, 1), p("marisol", 1, 2), p("teo", 1, 3)];
    expect([...staffColors([team[2]!, team[0]!, team[1]!])]).toEqual([
      ["dana", 0],
      ["marisol", 1],
      ["teo", 2],
    ]);
  });
  it("keeps everyone's colour when someone new is put first in the list", () => {
    const before = staffColors([p("dana", 1, 1), p("marisol", 1, 2)]);
    const after = staffColors([p("new", 9, 0), p("dana", 1, 1), p("marisol", 1, 2)]);
    for (const [id, color] of before) expect(after.get(id)).toBe(color);
    expect(after.get("new")).toBe(2);
  });
  it("starts again at the sixth person", () => {
    const six = Array.from({ length: 6 }, (_, i) => p(`p${i}`, i + 1, 0));
    expect([...staffColors(six).values()]).toEqual([0, 1, 2, 3, 4, 0]);
  });
});
