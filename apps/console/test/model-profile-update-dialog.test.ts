import { describe, expect, it } from "vitest";

function buildCandidateKey(input: {
  readonly provider: string;
  readonly model: string;
  readonly connectionVersionId: string;
}): string {
  return `${input.provider}|${input.connectionVersionId.trim()}|${input.model.trim()}`;
}

describe("model profile update draft binding", () => {
  it("invalidates draft test results when inference-affecting fields change", () => {
    const baseline = buildCandidateKey({
      provider: "OPENAI",
      model: "gpt-4o",
      connectionVersionId: "mpcv_1",
    });
    expect(
      buildCandidateKey({
        provider: "OPENAI",
        model: "gpt-4o-mini",
        connectionVersionId: "mpcv_1",
      }) === baseline,
    ).toBe(false);
    expect(
      buildCandidateKey({
        provider: "OPENAI",
        model: "gpt-4o",
        connectionVersionId: "mpcv_2",
      }) === baseline,
    ).toBe(false);
  });
});
