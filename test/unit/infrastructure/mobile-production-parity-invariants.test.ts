import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../helpers/tracked-source-files.ts";

function assertIncludes(source: string, expected: string, context: string): void {
  assert.ok(
    source.includes(expected),
    `${context}: missing invariant marker -> ${expected}`,
  );
}

function assertNotIncludes(
  source: string,
  forbidden: string,
  context: string,
): void {
  assert.ok(
    !source.includes(forbidden),
    `${context}: forbidden marker detected -> ${forbidden}`,
  );
}

test("manifest invariants: orientation allows landscape on tablet (must not be portrait-primary)", () => {
  const manifestFile = "frontend/src/app/manifest.ts";
  const source = read(manifestFile);

  assertNotIncludes(
    source,
    '"portrait-primary"',
    manifestFile,
  );
  assertIncludes(
    source,
    'orientation: "any"',
    manifestFile,
  );
});

test("upload dialog invariants: the panel stays inside the mobile viewport and keeps its actions reachable", () => {
  const dialogFile = "frontend/src/components/dashboard/ModuleDialog.tsx";
  const panelFile = "frontend/src/app/dashboard/admin/AdminReportsUploadPanel.tsx";
  const dialog = read(dialogFile);
  const panel = read(panelFile);

  assertIncludes(dialog, "max-h-[88vh]", dialogFile);
  assertIncludes(dialog, "w-[min(34rem,calc(100vw-2rem))]", dialogFile);
  // The form fits because it is split in two steps instead of scrolling.
  assertIncludes(panel, "<ModuleDialog", panelFile);
  assertIncludes(panel, 'type UploadStep = "assignment" | "document";', panelFile);
  assertNotIncludes(panel, "createPortal", panelFile);
});
