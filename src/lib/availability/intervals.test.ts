import { alignToStep, containing, intersect, merge, subtract, type Interval } from "./intervals";

const iv = (start: number, end: number): Interval => ({ start, end });
const list = (...pairs: [number, number][]) => pairs.map(([s, e]) => iv(s, e));

describe("merge", () => {
  it("returns nothing for no intervals or only empty ones", () => {
    expect(merge([])).toEqual([]);
    expect(merge(list([3, 3], [5, 4]))).toEqual([]);
  });

  it("sorts and joins overlapping intervals", () => {
    expect(merge(list([5, 8], [1, 3], [2, 6]))).toEqual(list([1, 8]));
  });

  it("joins touching intervals", () => {
    expect(merge(list([1, 3], [3, 5]))).toEqual(list([1, 5]));
  });

  it("keeps separate intervals apart and swallows contained ones", () => {
    expect(merge(list([1, 2], [4, 9], [5, 6], [10, 11]))).toEqual(list([1, 2], [4, 9], [10, 11]));
  });

  it("keeps equal starts in order of end", () => {
    expect(merge(list([1, 5], [1, 2]))).toEqual(list([1, 5]));
  });

  it("doesn't change its input", () => {
    const input = list([5, 8], [1, 3]);
    merge(input);
    expect(input).toEqual(list([5, 8], [1, 3]));
  });
});

describe("subtract", () => {
  it("handles empty sides", () => {
    expect(subtract([], list([1, 2]))).toEqual([]);
    expect(subtract(list([1, 4]), [])).toEqual(list([1, 4]));
    expect(subtract(list([1, 4]), list([2, 2]))).toEqual(list([1, 4]));
  });

  it("cuts a hole in the middle", () => {
    expect(subtract(list([0, 10]), list([3, 5]))).toEqual(list([0, 3], [5, 10]));
  });

  it("trims either end", () => {
    expect(subtract(list([0, 10]), list([-5, 2], [8, 20]))).toEqual(list([2, 8]));
  });

  it("removes everything when covered", () => {
    expect(subtract(list([2, 4]), list([0, 10]))).toEqual([]);
    expect(subtract(list([2, 4]), list([2, 4]))).toEqual([]);
  });

  it("leaves intervals alone when the cut only touches them", () => {
    expect(subtract(list([0, 5]), list([5, 8], [-3, 0]))).toEqual(list([0, 5]));
  });

  it("works across several intervals and cuts, in any order", () => {
    expect(subtract(list([20, 30], [0, 10]), list([25, 40], [2, 3], [5, 6], [-1, 1]))).toEqual(
      list([1, 2], [3, 5], [6, 10], [20, 25]),
    );
  });

  it("uses a cut that spans two intervals on both", () => {
    expect(subtract(list([0, 10], [12, 20]), list([8, 14]))).toEqual(list([0, 8], [14, 20]));
  });

  it("skips cuts that end before an interval", () => {
    expect(subtract(list([10, 20]), list([0, 1], [2, 3], [15, 16]))).toEqual(
      list([10, 15], [16, 20]),
    );
  });
});

describe("intersect", () => {
  it("is empty when either side is", () => {
    expect(intersect([], list([1, 2]))).toEqual([]);
    expect(intersect(list([1, 2]), [])).toEqual([]);
  });

  it("keeps the overlap", () => {
    expect(intersect(list([0, 10]), list([5, 15]))).toEqual(list([5, 10]));
    expect(intersect(list([5, 15]), list([0, 10]))).toEqual(list([5, 10]));
  });

  it("gives nothing for touching intervals", () => {
    expect(intersect(list([0, 5]), list([5, 9]))).toEqual([]);
  });

  it("handles many pieces", () => {
    expect(intersect(list([0, 4], [6, 10], [12, 14]), list([2, 7], [9, 13]))).toEqual(
      list([2, 4], [6, 7], [9, 10], [12, 13]),
    );
  });

  it("handles equal ends", () => {
    expect(intersect(list([0, 5]), list([1, 5]))).toEqual(list([1, 5]));
  });
});

describe("alignToStep", () => {
  it("leaves aligned values alone and rounds others up", () => {
    expect(alignToStep(30, 15)).toBe(30);
    expect(alignToStep(31, 15)).toBe(45);
    expect(alignToStep(0, 15)).toBe(0);
    expect(alignToStep(-7, 15)).toBe(0);
  });

  it("counts from an origin", () => {
    expect(alignToStep(12, 10, 5)).toBe(15);
    expect(alignToStep(15, 10, 5)).toBe(15);
  });

  it("refuses a step that isn't positive", () => {
    expect(() => alignToStep(1, 0)).toThrow(RangeError);
    expect(() => alignToStep(1, -15)).toThrow(RangeError);
    expect(() => alignToStep(1, Number.NaN)).toThrow(RangeError);
  });
});

describe("containing", () => {
  const free = list([0, 10], [20, 30], [40, 50]);

  it("finds the interval that holds the whole range", () => {
    expect(containing(free, 0, 10)).toBe(0);
    expect(containing(free, 22, 28)).toBe(1);
    expect(containing(free, 40, 50)).toBe(2);
  });

  it("is -1 when the range runs past an edge or sits in a gap", () => {
    expect(containing(free, 5, 11)).toBe(-1);
    expect(containing(free, 10, 12)).toBe(-1);
    expect(containing(free, 35, 36)).toBe(-1);
    expect(containing(free, -5, -1)).toBe(-1);
    expect(containing(free, 60, 61)).toBe(-1);
    expect(containing([], 0, 1)).toBe(-1);
  });
});
