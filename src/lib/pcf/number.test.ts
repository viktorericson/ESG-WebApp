import { describe, expect, it } from "vitest";
import { parseDanishNumber } from "./number";

describe("parseDanishNumber", () => {
  it.each([
    ["8.000", 8000],
    ["152.405", 152405],
    ["1.416,10", 1416.1],
    ["1416,1", 1416.1],
    ["1416.1", 1416.1],
    ["0,25", 0.25],
    ["0.0544", 0.0544],
    ["12 142", 12142],
    ["-4,74", -4.74],
    ["520,53", 520.53],
    [17772.06, 17772.06],
  ])("%s → %d", (input, expected) => {
    expect(parseDanishNumber(input)).toBeCloseTo(expected as number, 6);
  });

  it("tomt og ugyldigt", () => {
    expect(parseDanishNumber("")).toBeNull();
    expect(parseDanishNumber(undefined)).toBeNull();
    expect(parseDanishNumber("abc")).toBeNaN();
    expect(parseDanishNumber("1,2,3")).toBeNaN();
  });
});
