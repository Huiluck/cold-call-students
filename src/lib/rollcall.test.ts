import { describe, expect, it } from "vitest";
import { buildPool, pickCandidate, progressPercent, skipCandidate } from "./rollcall";

const seq = (values: number[]) => {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
};

describe("buildPool", () => {
  it("drops students already served this round", () => {
    expect(buildPool([1, 2, 3, 4], [2, 4], "no-repeat")).toEqual([1, 3]);
  });

  it("returns an empty pool when everyone has answered", () => {
    expect(buildPool([1, 2], [1, 2], "no-repeat")).toEqual([]);
  });

  it("keeps served students in fully random mode", () => {
    expect(buildPool([1, 2, 3], [1, 2], "random")).toEqual([1, 2, 3]);
  });

  it("does not mutate the input array", () => {
    const ids = [1, 2, 3];
    buildPool(ids, [1], "no-repeat");
    expect(ids).toEqual([1, 2, 3]);
  });
});

describe("pickCandidate", () => {
  it("returns null for an empty pool", () => {
    expect(pickCandidate([])).toBeNull();
  });

  it("maps the RNG range onto the pool", () => {
    expect(pickCandidate([7, 8, 9], () => 0)).toBe(7);
    expect(pickCandidate([7, 8, 9], () => 0.5)).toBe(8);
    expect(pickCandidate([7, 8, 9], () => 0.999)).toBe(9);
  });

  it("clamps a pathological RNG instead of returning undefined", () => {
    expect(pickCandidate([7, 8], () => 1)).toBe(8);
    expect(pickCandidate([7, 8], () => -0.4)).toBe(7);
  });

  it("can hit every candidate over many draws", () => {
    const seen = new Set<number>();
    const rand = seq([0, 0.34, 0.67, 0.99, 0.12, 0.5]);
    for (let i = 0; i < 12; i += 1) seen.add(pickCandidate([1, 2, 3], rand)!);
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });
});

describe("skipCandidate", () => {
  it("never returns the student currently on screen", () => {
    for (let i = 0; i < 20; i += 1) {
      expect(skipCandidate([1, 2], 1)).toBe(2);
      expect(skipCandidate([1, 2], 2)).toBe(1);
    }
  });

  it("reports no alternative when only one student is left", () => {
    expect(skipCandidate([5], 5)).toBeNull();
  });

  it("also avoids the current student in random mode", () => {
    expect(skipCandidate([1, 2, 3], 2, () => 0)).toBe(1);
    expect(skipCandidate([1, 2, 3], 1, () => 0)).toBe(2);
  });
});

describe("progressPercent", () => {
  it("is safe for an empty class", () => {
    expect(progressPercent(0, 0)).toBe(0);
  });

  it("clamps and rounds nothing beyond the bar", () => {
    expect(progressPercent(1, 4)).toBe(25);
    expect(progressPercent(9, 4)).toBe(100);
    expect(progressPercent(-1, 4)).toBe(0);
  });
});
