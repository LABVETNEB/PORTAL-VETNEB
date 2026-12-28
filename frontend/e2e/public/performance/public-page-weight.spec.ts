import { expect, type Page, test } from "@playwright/test";

import { ACCESS_DOCUMENT_PATHS, PUBLIC_DOCUMENT_PATHS } from "../../helpers/http-cache-policy";

// What a phone downloads to open each public page. Only the bundle that
// `next build` publishes has the real size, so this runs behind e2e:ci.
//
// Do not add page.route() here: it turns the browser cache off, and files that
// the visitor receives once are then counted twice.
const isProductionRunner =
  process.env.CI === "true" && process.env.VETNEB_E2E_PRODUCTION_RUNNER === "1";

/**
 * Most KB each kind of file may add to one page. Heaviest page on 2026-12-28:
 * code 220, styles 52, font 345, photos 199, document 22. Raise a limit only
 * when the extra weight is worth the wait it adds.
 */
const LIMITS_KB = { Script: 230, Stylesheet: 60, Font: 360, Image: 300, Document: 30 };

type Download = { url: string; kind: string; kb: number };

async function openingDownloads(page: Page, path: string): Promise<Download[]> {
  const session = await page.context().newCDPSession(page);
  const pending = new Map<string, Omit<Download, "kb">>();
  const downloads: Download[] = [];
  let lastActivity = Date.now();
  const finish = (requestId: string, bytes: number) => {
    const request = pending.get(requestId);
    pending.delete(requestId);
    lastActivity = Date.now();
    // Zero bytes means that the browser already had the file.
    if (request && bytes > 0) downloads.push({ ...request, kb: bytes / 1024 });
  };

  session.on("Network.requestWillBeSent", ({ requestId, request, type }) => {
    pending.set(requestId, { url: request.url, kind: type ?? "Other" });
    lastActivity = Date.now();
  });
  session.on("Network.loadingFinished", (event) => finish(event.requestId, event.encodedDataLength));
  session.on("Network.loadingFailed", (event) => finish(event.requestId, 0));
  await session.send("Network.enable");

  await page.goto(path);
  await expect
    .poll(() => pending.size === 0 && Date.now() - lastActivity > 500, { timeout: 15_000 })
    .toBe(true);

  return downloads;
}

test.describe("weight of the public pages on a phone", () => {
  test.skip(!isProductionRunner, "next dev serves uncompressed development code");
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  for (const path of [...PUBLIC_DOCUMENT_PATHS, ...ACCESS_DOCUMENT_PATHS]) {
    test(`${path} stays light and downloads each file once`, async ({ page }) => {
      const downloads = await openingDownloads(page, path);

      for (const [kind, limit] of Object.entries(LIMITS_KB)) {
        const files = downloads.filter((file) => file.kind === kind).sort((a, b) => b.kb - a.kb);
        const total = files.reduce((sum, file) => sum + file.kb, 0);
        const heaviest = files
          .slice(0, 5)
          .map((file) => `${Math.round(file.kb)} KB ${new URL(file.url).pathname}`)
          .join("\n");

        expect.soft(total, `${path}: ${kind} may add ${limit} KB. Heaviest:\n${heaviest}`).toBeLessThanOrEqual(limit);
      }

      // Without these three the page did not load and any limit would pass.
      expect(downloads.map((file) => file.kind)).toEqual(expect.arrayContaining(["Document", "Script", "Font"]));

      const files = downloads
        .filter((file) => file.kind in LIMITS_KB)
        .map((file) => new URL(file.url).pathname);
      expect(files.filter((file, index) => files.indexOf(file) !== index)).toEqual([]);
    });
  }
});
