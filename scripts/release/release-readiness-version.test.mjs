import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { readReleaseVersion } from "./read-version.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const DEVELOPMENT_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  ".github",
  "workflows",
  "development-verification.yml",
);

const RELEASE_QUALIFICATION_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  ".github",
  "workflows",
  "release-readiness.yml",
);

function assertVersionSteps(workflow, workflowLabel) {
  const version = readReleaseVersion();

  assert.match(
    workflow,
    /Read OSVA release version from VERSION|Set unpublished development OCI image identifier/,
    `${workflowLabel} must load VERSION or pin a development image before docker/helm/kind steps`,
  );

  if (workflow.includes("OSVA_IMAGE=osva:dev-verify-")) {
    assert.doesNotMatch(
      workflow,
      /OSVA_IMAGE=osva:\$\{VERSION\}/,
      `${workflowLabel} must not tag development builds with published VERSION image tags`,
    );
  } else {
    assert.match(
      workflow,
      /OSVA_IMAGE=osva:\$\{VERSION\}/,
      `${workflowLabel} must set OSVA_IMAGE from VERSION for release qualification`,
    );
  }

  assert.match(
    workflow,
    /--version "\$OSVA_RELEASE_VERSION"/,
    "Helm package must use OSVA_RELEASE_VERSION",
  );

  const forbiddenImageTag = `osva:1.0.0`;
  const forbiddenHelmVersion = `--version 1.0.0`;
  if (version !== "1.0.0") {
    assert.equal(
      workflow.includes(forbiddenImageTag),
      false,
      `${workflowLabel} must not hardcode ${forbiddenImageTag} when VERSION is ${version}`,
    );
    assert.equal(
      workflow.includes(forbiddenHelmVersion),
      false,
      `${workflowLabel} must not hardcode helm ${forbiddenHelmVersion} when VERSION is ${version}`,
    );
  }
}

describe("release and development workflow gates", () => {
  it("names development verification distinctly from release qualification", () => {
    const development = fs.readFileSync(DEVELOPMENT_WORKFLOW_PATH, "utf8");
    const release = fs.readFileSync(
      RELEASE_QUALIFICATION_WORKFLOW_PATH,
      "utf8",
    );
    assert.match(development, /^name: Development verification/m);
    assert.match(release, /^name: Release qualification/m);
    assert.match(
      development,
      /compose-distribution-consistency\.mjs --mode development/,
    );
    assert.match(
      release,
      /compose-distribution-consistency\.mjs --mode release/,
    );
    assert.match(release, /release-qualification-version\.mjs/);
    assert.doesNotMatch(
      release,
      /^\s*push:/m,
      "release qualification must not run on push",
    );
  });

  it("uses unpublished development image tags in development verification", () => {
    const development = fs.readFileSync(DEVELOPMENT_WORKFLOW_PATH, "utf8");
    assertVersionSteps(development, "development-verification.yml");
    assert.match(
      development,
      /OSVA_IMAGE=osva:dev-verify-\$\{GITHUB_SHA::12\}/,
    );
  });

  it("reads candidate version from VERSION for release qualification images", () => {
    const release = fs.readFileSync(
      RELEASE_QUALIFICATION_WORKFLOW_PATH,
      "utf8",
    );
    assertVersionSteps(release, "release-readiness.yml");
  });
});
