import type { ModelConnectivityVerificationDiagnostics } from "@osva/domain";
import { describe, expect, it } from "vitest";

import {
  diagnosticsToJson,
  modelProfileVersionVerificationFromRow,
} from "../src/mappers/model-connectivity-verification-mapper.js";
import type { modelProfileVersionVerifications } from "../src/schema/model-connectivity-verifications.js";

describe("model connectivity verification diagnostics mapper", () => {
  it("round-trips contentBlockTypes as string arrays in json", () => {
    const diagnostics: ModelConnectivityVerificationDiagnostics = {
      failureStage: "output_validation",
      contentBlockTypes: ["thinking", "text"],
      attemptedMaxOutputTokens: 1024,
      durationMs: 42,
    };

    const json = diagnosticsToJson(diagnostics);
    expect(json).toEqual({
      failureStage: "output_validation",
      contentBlockTypes: ["thinking", "text"],
      attemptedMaxOutputTokens: 1024,
      durationMs: 42,
    });
  });

  it("reads legacy comma-separated contentBlockTypes strings", () => {
    type Row = typeof modelProfileVersionVerifications.$inferSelect;
    const row = {
      modelProfileVersionId: "mpv_test",
      workspaceId: "ws_test",
      outcome: "FAILED",
      checkedAt: new Date("2026-01-01T00:00:00.000Z"),
      lastSuccessAt: null,
      failureCode: "INVALID_MODEL_RESPONSE",
      diagnosticsJson: {
        providerCode: "INVALID_MODEL_RESPONSE",
        contentBlockTypes: "text,thinking",
      },
      bindingConnectionVersionId: "mpcv_test",
      bindingCredentialVersionId: null,
      attemptId: "attempt_test",
    } satisfies Row;

    const record = modelProfileVersionVerificationFromRow(row);
    expect(record.diagnostics?.contentBlockTypes).toEqual(["text", "thinking"]);
  });
});
