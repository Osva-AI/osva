import { randomUUID } from "node:crypto";

import type { Page } from "playwright";

export interface M12_3ModelsBrowserSetupConfig {
  readonly connectionKey: string;
  readonly connectionName: string;
  readonly profileKey: string;
  readonly profileName: string;
  readonly modelId: string;
}

export interface M12_3ModelsBrowserSetupResult {
  readonly connectionVersionId: string;
  readonly profileVersionId: string;
}

/**
 * Guided setup wizard with a workspace-managed API key and a custom loopback
 * OpenAI-compatible endpoint (M12.3 fake provider).
 */
export async function completeModelsSetupWizardExternalSecret(
  page: Page,
  consoleOrigin: string,
  fakeOpenAiOrigin: string,
  config: M12_3ModelsBrowserSetupConfig,
): Promise<M12_3ModelsBrowserSetupResult> {
  await page.goto(`${consoleOrigin}/models?setup=1`);
  const dialog = page.getByTestId("model-setup-dialog");
  await dialog.waitFor({ timeout: 30_000 });

  await dialog.locator("#setup-connection-name").fill(config.connectionName);
  await dialog
    .locator("#setup-api-key")
    .fill(`sk-m12-3-browser-${randomUUID()}`);
  await dialog.getByText("Advanced settings").click();
  await dialog.locator("#setup-connection-endpoint").fill(fakeOpenAiOrigin);
  await dialog
    .getByLabel("Allow private or loopback networks for this endpoint")
    .check();
  await dialog.locator("#setup-connection-key").fill(config.connectionKey);

  const connectionVersionResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/model-provider-connections/") &&
      response.url().includes("/versions") &&
      !response.url().includes("/test") &&
      response.status() === 201,
  );
  await dialog.getByRole("button", { name: "Save & continue" }).click();
  const connectionVersionBody = (await (
    await connectionVersionResponsePromise
  ).json()) as { id: string };
  const connectionVersionId = connectionVersionBody.id;

  await dialog.locator("#setup-profile-name").waitFor({ timeout: 60_000 });
  await dialog.locator("#setup-profile-name").fill(config.profileName);
  const modelCombobox = dialog.getByRole("combobox", { name: "AI model" });
  await modelCombobox.waitFor({ timeout: 60_000 });
  await page
    .getByText("Loading models…")
    .waitFor({ state: "hidden", timeout: 120_000 })
    .catch(() => undefined);
  await dialog.getByText("Advanced settings").click();
  await dialog.locator("#setup-profile-key").fill(config.profileKey);
  await dialog.locator("#setup-model-id").fill(config.modelId);
  await modelCombobox.click();
  await modelCombobox.fill(config.modelId);
  await modelCombobox.press("Enter");

  const profileVersionResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/model-profiles/") &&
      response.url().includes("/versions") &&
      response.status() === 201,
  );
  await dialog.getByRole("button", { name: "Save & continue" }).click();
  const profileVersionBody = (await (
    await profileVersionResponsePromise
  ).json()) as { id: string };
  const profileVersionId = profileVersionBody.id;

  await dialog
    .getByRole("button", { name: "Test connection" })
    .waitFor({ timeout: 120_000 });
  const connectivityTestPromise = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/model-provider-connections/") &&
      response.url().includes("/test") &&
      response.status() === 200,
    { timeout: 120_000 },
  );
  await dialog.getByRole("button", { name: "Test connection" }).click();
  const connectivityBody = (await (await connectivityTestPromise).json()) as {
    status: string;
  };
  if (connectivityBody.status !== "READY") {
    throw new Error(
      `Connectivity test returned ${connectivityBody.status} for model ${config.modelId}`,
    );
  }
  await dialog.getByText("Model connection verified").waitFor({
    timeout: 30_000,
  });
  await dialog.getByRole("button", { name: "Finish" }).click();
  await dialog.getByText("Your model is configured").waitFor({
    timeout: 30_000,
  });
  await dialog.getByLabel("Close setup").click();
  await dialog.waitFor({ state: "hidden", timeout: 15_000 });

  return { connectionVersionId, profileVersionId };
}
