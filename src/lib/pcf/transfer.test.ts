import { describe, expect, it } from "vitest";
import { remapLineKey } from "./transfer";

describe("PCF i koncernflytning", () => {
  const ids = new Map([
    ["sa1", "nyA"],
    ["c1", "nyC"],
    ["inv1", "nyI1"],
    ["inv2", "nyI2"],
  ]);

  it("oversætter id'er i PCF-linjernes nøgler", () => {
    expect(remapLineKey("src:sa1", ids)).toBe("src:nyA");
    expect(remapLineKey("comp:c1:MATERIAL", ids)).toBe("comp:nyC:MATERIAL");
    expect(remapLineKey("tr:c:c1:inv2", ids)).toBe("tr:c:nyC:nyI2");
    expect(remapLineKey("tr:s:inv1:inv2", ids)).toBe("tr:s:nyI1:nyI2");
  });

  it("lader ukendte dele stå", () => {
    expect(remapLineKey("src:ukendt", ids)).toBe("src:ukendt");
  });
});
