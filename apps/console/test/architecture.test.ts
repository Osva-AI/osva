import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const IMPORT_FROM_PATTERN =
  /(?:import|export)(?:\s+type)?(?:[\s\S]*?\sfrom\s*|\s+)\s*["']([^"']+)["']/g;

function walkClientSources(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkClientSources(fullPath));
    } else if (
      entry.isFile() &&
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

function collectImportSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  for (const match of stripped.matchAll(IMPORT_FROM_PATTERN)) {
    const specifier = match[1];
    if (specifier !== undefined) {
      specifiers.push(specifier);
    }
  }
  return specifiers;
}

describe("console architecture guards", () => {
  it("does not depend on @osva/db", () => {
    const packageJsonPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../package.json",
    );
    const pkg = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.["@osva/db"]).toBeUndefined();
  });

  it("does not import the @osva/domain server barrel from client runtime", () => {
    const clientRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../src/client",
    );
    const violations: string[] = [];
    for (const file of walkClientSources(clientRoot)) {
      const source = readFileSync(file, "utf8");
      for (const specifier of collectImportSpecifiers(source)) {
        if (specifier === "@osva/domain") {
          violations.push(
            `${path.relative(clientRoot, file)} imports ${specifier}`,
          );
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
