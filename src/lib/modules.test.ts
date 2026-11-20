import { describe, expect, it } from "vitest";
import { enabledModules, fallbackHome, moduleFromPath, moduleHome } from "./modules";

describe("modules", () => {
  it("lister slåede moduler til", () => {
    expect(enabledModules({ esgEnabled: true, pcfEnabled: false })).toEqual(["esg"]);
    expect(enabledModules({ esgEnabled: true, pcfEnabled: true })).toEqual(["esg", "pcf"]);
    expect(enabledModules({ esgEnabled: false, pcfEnabled: true })).toEqual(["pcf"]);
    expect(enabledModules({ esgEnabled: false, pcfEnabled: false })).toEqual([]);
  });

  it("finder modulets forside", () => {
    expect(moduleHome("o1", "esg")).toBe("/org/o1");
    expect(moduleHome("o1", "pcf")).toBe("/org/o1/pcf");
  });

  it("sender videre til det andet modul eller indstillinger", () => {
    expect(fallbackHome("o1", { esgEnabled: false, pcfEnabled: true }, "esg")).toBe("/org/o1/pcf");
    expect(fallbackHome("o1", { esgEnabled: true, pcfEnabled: false }, "pcf")).toBe("/org/o1");
    expect(fallbackHome("o1", { esgEnabled: false, pcfEnabled: false }, "pcf")).toBe("/org/o1/settings");
  });

  it("udleder modulet fra stien", () => {
    expect(moduleFromPath("/org/o1/pcf/products", "o1")).toBe("pcf");
    expect(moduleFromPath("/org/o1/pcf", "o1")).toBe("pcf");
    expect(moduleFromPath("/org/o1/companies/c1", "o1")).toBe("esg");
    expect(moduleFromPath("/org/o1", "o1")).toBe("esg");
  });
});
