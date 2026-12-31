import { dirname, relative, resolve } from "node:path";
import { readSourceFile } from "./tracked-source-files.ts";

const GLOBALS_CSS_PATH = "frontend/src/app/globals.css";

// The dashboard layout imports this composition root; globals.css does not.
const DASHBOARD_CSS_PATH = "frontend/src/styles/dashboard/index.css";

// Match any @import "....css" so globals.css's shared-surface import and
// index.css's relative module imports ("./navigation.css") are captured.
// Non-.css imports (e.g. "tailwindcss") are ignored; the resolved path is then
// filtered to the styles trees below.
const CSS_IMPORT_RE = /@import\s+["']([^"']+\.css)["']\s*;/g;
const COMPOSED_DIR_SEGMENTS = ["/styles/shared/", "/styles/dashboard/"];

function isComposedCssPath(absolutePath: string): boolean {
  const normalized = absolutePath.replace(/\\/g, "/");
  return COMPOSED_DIR_SEGMENTS.some((segment) => normalized.includes(segment));
}

function readNormalized(absolutePath: string): string {
  return readSourceFile(relative(process.cwd(), absolutePath));
}

/**
 * Returns the CSS a dashboard route loads, in cascade order: globals.css with
 * the styles/shared files it @imports, then styles/dashboard/index.css with
 * every module it @imports.
 *
 * Text-based CSS contract tests must read this composed source so selectors
 * and sections resolve regardless of which file they live in.
 */
export function readDashboardCssSource(): string {
  const parts: string[] = [];
  const seen = new Set<string>();

  const inline = (absolutePath: string): void => {
    if (seen.has(absolutePath)) return;
    seen.add(absolutePath);
    const source = readNormalized(absolutePath);
    parts.push(source);
    const currentDir = dirname(absolutePath);
    for (const match of source.matchAll(CSS_IMPORT_RE)) {
      const importedAbsolute = resolve(currentDir, match[1]);
      if (isComposedCssPath(importedAbsolute)) {
        inline(importedAbsolute);
      }
    }
  };

  inline(resolve(process.cwd(), GLOBALS_CSS_PATH));
  inline(resolve(process.cwd(), DASHBOARD_CSS_PATH));
  return parts.join("\n");
}
