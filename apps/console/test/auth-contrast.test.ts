import { describe, expect, it } from "vitest";

import { contrastRatio } from "./integration/ux-v2-auth-browser-helpers";

describe("auth contrast helper", () => {
  it("computes WCAG contrast between rgb colors", () => {
    const ratio = contrastRatio("rgb(23, 34, 56)", "rgb(255, 255, 255)");
    expect(ratio).toBeGreaterThan(10);
  });

  it("documents auth-shell primary token pairs (match --action-primary)", () => {
    const lightPrimary = contrastRatio(
      "rgb(255, 255, 255)",
      "rgb(70, 94, 233)",
    );
    const darkPrimary = contrastRatio("rgb(15, 21, 36)", "rgb(151, 167, 255)");
    expect(lightPrimary).toBeGreaterThanOrEqual(4.5);
    expect(darkPrimary).toBeGreaterThanOrEqual(4.5);
    expect(lightPrimary).toBeCloseTo(5.2, 1);
    expect(darkPrimary).toBeCloseTo(8.05, 1);
  });
});
