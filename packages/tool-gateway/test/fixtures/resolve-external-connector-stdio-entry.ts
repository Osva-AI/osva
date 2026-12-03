import fs from "node:fs";
import path from "node:path";

/** Packages that osva-connectors stdio test fixtures import at startup. */
const EXTERNAL_STDIO_FIXTURE_PACKAGES = ["@osva-ai/connector-sdk"] as const;

export function resolveConnectorCheckoutNodeModulesForStdioEntry(
  stdioEntryAbsolutePath: string,
): string | undefined {
  let dir = path.dirname(path.resolve(stdioEntryAbsolutePath));
  const root = path.parse(dir).root;
  while (true) {
    const candidate = path.join(dir, "node_modules");
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    if (dir === root) {
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return undefined;
}

export function stdioEntryHasConnectorFixtureDependencies(
  stdioEntryAbsolutePath: string,
): boolean {
  const nodeModules = resolveConnectorCheckoutNodeModulesForStdioEntry(
    stdioEntryAbsolutePath,
  );
  if (nodeModules === undefined) {
    return false;
  }
  return EXTERNAL_STDIO_FIXTURE_PACKAGES.every((pkg) =>
    fs.existsSync(path.join(nodeModules, ...pkg.split("/"), "package.json")),
  );
}

/**
 * Removes explicit stdio entry overrides from a child-process environment when
 * {@link connectorsRoot} is supplied, so a stale machine env cannot override the
 * intended connectors checkout.
 */
export function applyConnectorsRootStdioFixtureEnvironment(
  env: NodeJS.ProcessEnv,
  options: {
    readonly connectorsRoot?: string;
    readonly explicitPathEnvVars: readonly string[];
    readonly connectorsRootEnvVar: string;
  },
): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = { ...env };
  if (
    options.connectorsRoot === undefined ||
    options.connectorsRoot.trim().length === 0
  ) {
    return next;
  }
  next[options.connectorsRootEnvVar] = options.connectorsRoot.trim();
  for (const name of options.explicitPathEnvVars) {
    delete next[name];
  }
  return next;
}

export interface ResolveExternalConnectorStdioEntryOptions {
  /**
   * Environment variables checked in order for an absolute path to a built stdio entry script.
   * The first non-empty value whose path exists on disk wins.
   */
  readonly explicitPathEnvVars: readonly string[];
  /**
   * When set with {@link stdioFixtureRelativePathFromRoot}, resolves
   * `path.join(connectorsRoot, relativeFixturePath)`.
   */
  readonly connectorsRootEnvVar?: string;
  readonly stdioFixtureRelativePathFromRoot?: string;
}

/**
 * Resolves a built external connector stdio entry for ToolGateway integration tests.
 *
 * Connector repositories should publish a test stdio fixture and document the relative path
 * from the repo root. OSVA integration jobs set either an explicit entry path or
 * `OSVA_CONNECTORS_ROOT` plus the documented relative path.
 */
export function resolveExternalConnectorStdioEntry(
  options: ResolveExternalConnectorStdioEntryOptions,
): string | undefined {
  for (const envVar of options.explicitPathEnvVars) {
    const explicit = process.env[envVar]?.trim();
    if (
      explicit !== undefined &&
      explicit.length > 0 &&
      fs.existsSync(explicit)
    ) {
      const resolved = path.resolve(explicit);
      if (stdioEntryHasConnectorFixtureDependencies(resolved)) {
        return resolved;
      }
    }
  }

  const rootEnv = options.connectorsRootEnvVar;
  const relativePath = options.stdioFixtureRelativePathFromRoot;
  if (rootEnv === undefined || relativePath === undefined) {
    return undefined;
  }

  const root = process.env[rootEnv]?.trim();
  if (root === undefined || root.length === 0) {
    return undefined;
  }

  const built = path.join(root, relativePath);
  if (fs.existsSync(built)) {
    return path.resolve(built);
  }

  return undefined;
}

const DEFAULT_SIBLING_CONNECTORS_REPO = "osva-connectors";

/**
 * Resolves the osva-connectors checkout used by B7.x in-repo stdio wrapper fixtures.
 * Honors `OSVA_CONNECTORS_ROOT`, then a sibling `../osva-connectors` directory when
 * {@link options.osvaRepoRoot} is provided (matches acceptance runner behavior).
 */
export function resolveOsvaConnectorsCheckoutRoot(options?: {
  readonly osvaRepoRoot?: string;
}): string | undefined {
  const explicit = process.env.OSVA_CONNECTORS_ROOT?.trim();
  if (explicit !== undefined && explicit.length > 0) {
    const resolved = path.resolve(explicit);
    return fs.existsSync(resolved) ? resolved : undefined;
  }

  const osvaRoot = options?.osvaRepoRoot?.trim();
  if (osvaRoot === undefined || osvaRoot.length === 0) {
    return undefined;
  }

  const sibling = path.resolve(osvaRoot, "..", DEFAULT_SIBLING_CONNECTORS_REPO);
  return fs.existsSync(sibling) ? sibling : undefined;
}

/** Built connector dist artifacts required by B7.3 Shopify + GA4 stdio wrapper fixtures. */
export function osvaConnectorsB7_3ConnectorDistsReady(
  connectorsRoot: string,
): boolean {
  const root = path.resolve(connectorsRoot);
  const shopifyConnector = path.join(
    root,
    "packages",
    "shopify",
    "dist",
    "connector.js",
  );
  const ga4Connector = path.join(
    root,
    "packages",
    "ga4",
    "dist",
    "connector.js",
  );
  return fs.existsSync(shopifyConnector) && fs.existsSync(ga4Connector);
}

export function isExternalConnectorIntegrationRequired(
  requireEnvVars: readonly string[],
): boolean {
  return requireEnvVars.some((name) => process.env[name] === "true");
}

export interface MissingExternalConnectorFixtureMessageOptions {
  readonly connectorLabel: string;
  readonly buildInstructions: readonly string[];
  readonly explicitPathEnvVars: readonly string[];
  readonly connectorsRootEnvVar?: string;
  readonly stdioFixtureRelativePathFromRoot?: string;
}

export function missingExternalConnectorFixtureMessage(
  options: MissingExternalConnectorFixtureMessageOptions,
): string {
  const explicitHints = options.explicitPathEnvVars
    .map((name) => `  ${name}=<absolute path to stdio entry>`)
    .join("\n");
  const rootHint =
    options.connectorsRootEnvVar !== undefined &&
    options.stdioFixtureRelativePathFromRoot !== undefined
      ? `\nOr set ${options.connectorsRootEnvVar} to the connector repository checkout (fixture at ${options.stdioFixtureRelativePathFromRoot}).`
      : "";

  return [
    `${options.connectorLabel} ToolGateway integration requires a built test stdio fixture.`,
    ...options.buildInstructions,
    "Then configure:",
    explicitHints,
    rootHint,
  ]
    .filter((line) => line.length > 0)
    .join("\n");
}
