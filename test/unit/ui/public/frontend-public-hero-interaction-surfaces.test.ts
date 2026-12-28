import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";

const GLOBALS_CSS_PATH = "frontend/src/app/globals.css";

test("public hero interaction surfaces define action tile primitives", () => {
  const source = read(GLOBALS_CSS_PATH);

  assert.ok(source.includes(".public-hero-action-grid"));
  assert.ok(source.includes(".public-hero-action-tile"));
  assert.ok(source.includes(".public-hero-action-tile-label"));
  assert.ok(source.includes(".public-hero-action-tile-title"));
  assert.ok(source.includes(".public-hero-action-tile-copy"));
  assert.ok(source.includes("grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2"));
});
