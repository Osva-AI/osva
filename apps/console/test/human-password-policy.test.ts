import { describe, expect, it } from "vitest";

import {
  HUMAN_PASSWORD_MIN_LENGTH,
  evaluatePasswordRequirements,
  passwordMeetsPolicy,
} from "../src/client/lib/human-password-policy";

describe("human password policy", () => {
  it("accepts passwords at the documented minimum length", () => {
    const password = "a".repeat(HUMAN_PASSWORD_MIN_LENGTH);
    expect(passwordMeetsPolicy(password)).toBe(true);
    expect(evaluatePasswordRequirements(password)[0]?.met).toBe(true);
  });

  it("rejects passwords below the documented minimum length", () => {
    const password = "a".repeat(HUMAN_PASSWORD_MIN_LENGTH - 1);
    expect(passwordMeetsPolicy(password)).toBe(false);
    expect(evaluatePasswordRequirements(password)[0]?.met).toBe(false);
  });
});
