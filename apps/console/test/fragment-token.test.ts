import { afterEach, describe, expect, it } from "vitest";

import {
  clearFragmentTokenFromHistory,
  readFragmentToken,
} from "../src/client/lib/fragment-token";

describe("fragment token helpers", () => {
  const originalHash = window.location.hash;
  const originalPath = `${window.location.pathname}${window.location.search}`;

  afterEach(() => {
    window.history.replaceState(null, "", `${originalPath}${originalHash}`);
  });

  it("reads token from hash query", () => {
    expect(readFragmentToken("#token=synthetic-token")).toBe("synthetic-token");
    expect(readFragmentToken("token=padded")).toBe("padded");
  });

  it("clears hash while preserving path and search", () => {
    window.history.replaceState(
      null,
      "",
      "/setup?returnTo=%2Foverview#token=abc",
    );
    clearFragmentTokenFromHistory();
    expect(window.location.pathname).toBe("/setup");
    expect(window.location.search).toBe("?returnTo=%2Foverview");
    expect(window.location.hash).toBe("");
    expect(readFragmentToken(window.location.hash)).toBe("");
  });
});
