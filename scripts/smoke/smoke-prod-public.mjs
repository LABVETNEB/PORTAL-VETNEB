const FRONTEND_URL = (process.env.PROD_FRONTEND_URL ?? "https://www.vetneb.com.ar").replace(/\/+$/, "");
const API_URL = (process.env.PROD_API_URL ?? "https://api.vetneb.com.ar").replace(/\/+$/, "");

// El frontend se duerme en el plan gratuito de Render y tarda en despertar.
const TIMEOUT_MS = 90_000;

function fail(message, error) {
  console.error("SMOKE PROD PUBLIC FALLO");
  console.error(message);
  if (error) {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function readJson(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text };
  }
}

async function fetchWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { signal: controller.signal });
  } catch (error) {
    if (error?.name === "AbortError") {
      fail(`TIMEOUT (>${TIMEOUT_MS}ms): ${url}`);
    }
    fail(`ERROR DE RED: ${url}`, error);
  } finally {
    clearTimeout(timer);
  }
}

async function run() {
  console.log("INICIANDO SMOKE PROD PUBLIC");
  console.log(`FRONTEND : ${FRONTEND_URL}`);
  console.log(`API      : ${API_URL}`);
  console.log("");

  // GET /health
  const healthRes = await fetchWithTimeout(`${API_URL}/health`);
  const healthJson = await readJson(healthRes);

  assert(healthRes.ok, `HEALTH HTTP ${healthRes.status}`);
  assert(healthJson?.success === true, `HEALTH success=${healthJson?.success} (esperado true)`);
  if (healthJson?.status !== undefined) {
    assert(healthJson.status === "ok", `HEALTH status=${healthJson.status} (esperado ok)`);
  }
  console.log("OK /health");

  // GET frontend /
  const frontendRes = await fetchWithTimeout(`${FRONTEND_URL}/`);
  assert(frontendRes.ok, `FRONTEND HTTP ${frontendRes.status}`);
  console.log(`OK ${FRONTEND_URL}/`);

  // GET /robots.txt
  const robotsRes = await fetchWithTimeout(`${FRONTEND_URL}/robots.txt`);
  assert(robotsRes.ok, `ROBOTS.TXT HTTP ${robotsRes.status}`);
  console.log("OK /robots.txt");

  // GET /sitemap.xml
  const sitemapRes = await fetchWithTimeout(`${FRONTEND_URL}/sitemap.xml`);
  assert(sitemapRes.ok, `SITEMAP.XML HTTP ${sitemapRes.status}`);
  const sitemapText = await sitemapRes.text();
  assert(sitemapText.includes(FRONTEND_URL), `SITEMAP no contiene ${FRONTEND_URL}`);
  console.log("OK /sitemap.xml");

  // GET /favicon.ico
  const faviconRes = await fetchWithTimeout(`${FRONTEND_URL}/favicon.ico`);
  assert(faviconRes.ok, `FAVICON.ICO HTTP ${faviconRes.status}`);
  const faviconBytes = new Uint8Array(await faviconRes.arrayBuffer());
  assert(faviconBytes.byteLength > 0, "FAVICON.ICO body vacío");
  assert(
    faviconBytes[0] === 0x00 &&
      faviconBytes[1] === 0x00 &&
      faviconBytes[2] === 0x01 &&
      faviconBytes[3] === 0x00,
    `FAVICON.ICO magic bytes inválidos: ${Array.from(faviconBytes.slice(0, 4))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(" ")}`
  );
  console.log("OK /favicon.ico");

  for (const path of ["/profesionales", "/verificar", "/privacidad", "/terminos"]) {
    const page = await fetchWithTimeout(`${FRONTEND_URL}${path}`);
    assert(page.ok, `${path} HTTP ${page.status}`);
    console.log(`OK ${path}`);
  }

  // Migración 0035: la guía lee las tablas nuevas.
  const guideRes = await fetchWithTimeout(`${API_URL}/api/public/guide/directory`);
  const guideJson = await readJson(guideRes);
  assert(guideRes.ok && Array.isArray(guideJson.clinics), `GUÍA HTTP ${guideRes.status}`);
  assert(
    guideJson.clinics.every(({ clinicId }) => sitemapText.includes(`/profesionales/${clinicId}<`)),
    "SITEMAP sin todas las fichas publicadas",
  );
  console.log(`OK guía (${guideJson.clinics.length} clínicas)`);

  // Migración 0036: un código que no existe se busca en la tabla y no se encuentra.
  const sealRes = await fetchWithTimeout(`${API_URL}/api/public/report-seals/${"0".repeat(20)}`);
  const sealJson = await readJson(sealRes);
  assert(
    sealRes.status === 404 && sealJson?.error === "Código no encontrado",
    `VERIFICACIÓN DE INFORMES HTTP ${sealRes.status}`,
  );
  console.log("OK verificación de informes");

  console.log("");
  console.log("SMOKE PROD PUBLIC COMPLETO OK");
}

run().catch((error) => {
  fail("ERROR INESPERADO EN SMOKE PROD PUBLIC", error);
});
