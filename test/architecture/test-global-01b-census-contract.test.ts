import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import {
  type CensusCorpus,
  countMatchingLines,
  countOccurrences,
  createTrackedCorpus,
  filesMatching,
  filesUnder,
  sourceFilesUnder,
  specFiles,
  totalLines,
} from "../helpers/census/corpus.ts";
import {
  type CensusClassification,
  classifyCorpus,
  inventory,
} from "../helpers/census/classify.ts";
import {
  ORACLE_CLASSES,
  SUBSTRING_DOMINANCE,
  couplingCensus,
} from "../helpers/census/coupling.ts";
import {
  DIFFUSED_OWNERSHIP_THRESHOLD,
  ownershipCensus,
} from "../helpers/census/ownership.ts";
import {
  stalePathCensus,
  staleRegistryEvidence,
} from "../helpers/census/stale-paths.ts";
import {
  type CensusEntry,
  type CensusGuard,
  type LedgerReport,
  declarationViolation,
  evaluateEntry,
  guardViolation,
  ledgerViolations,
} from "../helpers/census/ledger.ts";
import { analyzeTapOutput } from "../helpers/census/tap-performance.ts";

/**
 * TEST-GLOBAL-01B — contrato de censo.
 *
 * Regla de fuente única (§31.2 del documento rector `LIMPIEZA TEST GLOBAL`):
 *
 *   FUENTE DE VERDAD  el árbol tracked (`git ls-files` + lectura del árbol).
 *                     Ninguna cifra vigente se escribe a mano: cada una la
 *                     produce `compute()` sobre el corpus.
 *   CÁLCULO           el tooling versionado de `test/helpers/census/**`.
 *                     Determinista, sin red, sin `.env`, sin escribir disco.
 *   GUARD             este contrato. Compara el cálculo contra un INVARIANTE,
 *                     un UMBRAL o una BANDA, no contra un literal exacto,
 *                     salvo en las cifras cuyo cambio debe forzar revisión
 *                     humana. Cada congelación lleva su motivo escrito.
 *   REVISIÓN          `TEST-GLOBAL-11` audita este censo (§31.2, `TG-A08`).
 *
 * Los únicos literales de este archivo son (a) cifras HISTÓRICAS del Anexo A
 * —registro del pasado, no afirmación sobre el árbol— y (b) los motivos y
 * razones de divergencia. El valor vigente y la diferencia se calculan.
 *
 * Alcance: las cifras de A.0 que se obtienen ejecutando la suite, el coverage
 * o GitHub (entradas del runner, 9 FAILED, tiempos, CI) NO se reproducen
 * aquí: dependen de host, DB y red. Quedan declaradas en
 * `EXECUTION_DERIVED_METRICS` con el comando del repo que las reproduce.
 */

const corpus: CensusCorpus = createTrackedCorpus();
const classification: CensusClassification = classifyCorpus(corpus);
const specs = specFiles(corpus);
const testTypeScriptFiles = filesUnder(corpus, "test").filter((file) =>
  file.endsWith(".ts"),
);
const coupling = couplingCensus(corpus, classification);
const ownership = ownershipCensus(corpus);
const paths = stalePathCensus(corpus);
const volumes = inventory(corpus);

/** Banda relativa admitida para magnitudes que crecen por trabajo legítimo. */
const GROWTH_TOLERANCE = 0.25;

const BAND: CensusGuard = {
  kind: "TOLERANCE_BAND",
  tolerance: GROWTH_TOLERANCE,
};
const FROZEN: CensusGuard = { kind: "FROZEN_EXACT" };
const NON_INCREASING: CensusGuard = { kind: "NON_INCREASING" };
const NON_DECREASING: CensusGuard = { kind: "NON_DECREASING" };

function folderFiles(folder: string): number {
  return (
    classification.byFolder.find((entry) => entry.folder === folder)?.files ?? 0
  );
}

function folderLines(folder: string): number {
  return (
    classification.byFolder.find((entry) => entry.folder === folder)?.lines ?? 0
  );
}

function specsUnder(folder: string): readonly { readonly path: string }[] {
  return classification.specs.filter((spec) =>
    spec.path.startsWith(`${folder}/`),
  );
}

function filesystemShare(folder: string): number {
  const inFolder = classification.specs.filter((spec) =>
    spec.path.startsWith(`${folder}/`),
  );

  if (inFolder.length === 0) {
    throw new Error(`no specs under ${folder}`);
  }

  return Math.round(
    (inFolder.filter((spec) => spec.readsFilesystem).length / inFolder.length) *
      100,
  );
}

function supportConsumers(supportFile: string): number {
  const entry = ownership.supportConsumers.find(
    (candidate) => candidate.supportFile === supportFile,
  );

  if (!entry) {
    throw new Error(`support module absent from the census: ${supportFile}`);
  }

  return entry.consumers.length;
}

function productionVolume(root: string, field: "files" | "lines"): number {
  const entry = volumes.production.find((candidate) => candidate.root === root);

  if (!entry) {
    throw new Error(`production root absent from the census: ${root}`);
  }

  return entry[field];
}

function statusAssertions(status: string): number {
  return classification.specs.reduce(
    (sum, spec) => sum + (spec.httpStatusAssertions[status] ?? 0),
    0,
  );
}

function ownReaderFiles(form: string): number {
  return classification.specs.filter((spec) =>
    spec.ownReaderForms.includes(form),
  ).length;
}

/**
 * Libro mayor del censo. Cada fila `AUDIT_DERIVED_NOT_YET_REPRODUCIBLE` y cada
 * fila `REPRODUCIBLE_*` de §6 aparece aquí exactamente una vez, con su
 * resolución. `REPRODUCED` = el tooling devuelve la cifra del Anexo A sobre
 * este árbol. `RECLASSIFIED` = la definición versionada difiere de la del
 * scratchpad no recuperable (A.4) y la diferencia queda declarada y calculada.
 */
const CENSUS_LEDGER: readonly CensusEntry[] = [
  // ── §6.1 volumen ──────────────────────────────────────────────────────────
  {
    row: "A0-06-VOLUME",
    section: "§6.1",
    metric: "archivos tracked bajo test/**",
    historical: 576,
    compute: () => volumes.testFiles,
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "El volumen crece por trabajo legítimo: banda, nunca igualdad.",
  },
  {
    row: "A0-06-VOLUME",
    section: "§6.1",
    metric: "specs ejecutables test/**/*.test.ts",
    historical: 562,
    compute: () => volumes.specs,
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "Añadir specs es trabajo legítimo (§31.2, fila No congelable).",
  },
  {
    row: "A0-06-VOLUME",
    section: "§6.1",
    metric: "archivos de soporte bajo test/**",
    historical: 14,
    baseline: 22,
    compute: () => volumes.supportFiles,
    resolution: "RECLASSIFIED",
    guard: { kind: "TOLERANCE_BAND", tolerance: 0.5 },
    motive:
      "01B añade los módulos de censo versionados bajo test/helpers/census: la banda del 50 % absorbe esa alta y sigue siendo umbral, no pase libre. Re-anclaje 14 -> 22: main@36ef743aabf0863100cd35a19a4e86e055bf8e68 producia 21 archivos de soporte (tope exacto de la banda 14 +- 7) y TEST-GLOBAL-07 anade test/unit/ui/dashboard/dashboard-source-oracle.ts, el oracle semantico que comparten los 16 specs de U(07/dashboard) en lugar de copiarlo en cada uno, lo que lleva el valor a 22. Crecimiento intencional dentro de TEST-GLOBAL-07: se re-ancla el baseline a 22 sin ampliar la tolerancia y sin excluir ningun archivo del inventario.",
  },
  {
    row: "A0-06-VOLUME",
    section: "§6.1",
    metric: "casos test( de primer nivel",
    historical: 4530,
    baseline: 5664,
    compute: () => classification.totals.tests,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Los casos test( son magnitud de volumen, no invariante (§31.2). Re-anclaje 4530 -> 5664: main@cbc10dd2 producia 5663, el tope exacto de la banda 4530 +- 1133, y PR-SEC-17 agrega un caso de rechazo por firma de contenido en supabase.test.ts, lo que lleva el valor a 5664. Crecimiento intencional: se re-ancla el baseline al valor medido despues de implementar, sin ampliar GROWTH_TOLERANCE, sin tolerancia propia y sin excluir ningun archivo del inventario.",
  },
  {
    row: "A0-06-VOLUME",
    section: "§6.1",
    metric: "LOC tracked bajo test/**",
    historical: 156887,
    baseline: 196698,
    compute: () => volumes.testLines,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "LOC es explícitamente no congelable (§31.2). Re-anclaje 156887 -> 196698: main@f30107771c4bc74b0d84309b4ceec1531384acdf producia 195739, a 370 lineas del tope de la banda 156887 +- 39222 (196109). GLOBAL-SEARCH-1 suma 959 lineas netas de test/**: los specs de la API de busqueda global (dominio, forma del SQL generado, rutas con dos clinicas y sesion admin, aislamiento contra PostgreSQL real con 2.000 informes por clinica) y la realineacion de M45, M46 y M48, mas este re-anclaje. Crecimiento intencional: se re-ancla el baseline al valor medido despues de implementar, sin ampliar GROWTH_TOLERANCE, sin tolerancia propia y sin excluir ningun archivo del inventario.",
  },
  {
    row: "A0-06-VOLUME",
    section: "§8",
    metric: "assertions assert.*",
    historical: 20623,
    baseline: 25952,
    compute: () => classification.totals.assertions,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Assertions es magnitud no congelable (§31.2). Re-anclaje 20623 -> 25952: main@151bb648a0e191a4e720a91dd6ccc22f9a964d35 producia 25771, a 8 assertions del tope de la banda 20623 +- 5156 (25779). PR-SEC-16 suma 181 assertions: la realineacion de report-route-service.test.ts al contrato transaccional, el test del adaptador de compensacion, la simulacion con rollback del runner real, el caso del 42703 envuelto en report-command-repository-contract.test.ts y el spec contra PostgreSQL real (rollback, 23505, 23503, concurrencia). Crecimiento intencional: se re-ancla el baseline al valor medido despues de implementar, sin ampliar GROWTH_TOLERANCE, sin tolerancia propia y sin excluir ningun archivo del inventario.",
  },
  // ── §6.1 invariantes congelados ───────────────────────────────────────────
  {
    row: "A0-06-ABSENCES",
    section: "§6.1",
    metric: "specs en test/ raíz",
    historical: 0,
    compute: () => volumes.rootSpecs.length,
    resolution: "REPRODUCED",
    guard: FROZEN,
    // Contrato de layout vigente (test-support-layout-contract): un spec en
    // raíz reintroduce la estructura previa a la reorganización física.
    motive: "Congelado en 0: su cambio exige revisión humana del layout.",
  },
  {
    row: "A0-06-ABSENCES",
    section: "§6.1",
    metric: "specs que marcan foco exclusivo de caso",
    historical: 0,
    compute: () => filesMatching(corpus, specs, /\.only\(/).length,
    resolution: "REPRODUCED",
    guard: FROZEN,
    // El foco exclusivo silencia el resto del archivo en CI: falso verde.
    motive:
      "Congelado en 0: el foco exclusivo de caso apaga cobertura sin avisar.",
  },
  {
    row: "A0-06-ABSENCES",
    section: "§6.1",
    metric: "líneas describe( de primer nivel",
    historical: 0,
    compute: () => countMatchingLines(corpus, specs, /^\s*describe\(/),
    resolution: "REPRODUCED",
    guard: FROZEN,
    motive: "Congelado en 0: la convención de la suite es test() plano.",
  },
  {
    row: "A0-06-ABSENCES",
    section: "§12.2",
    metric: "specs que usan la API de dobles de node:test",
    historical: 0,
    compute: () =>
      filesMatching(corpus, specs, /mock\.(fn|method|module|timers)/).length,
    resolution: "REPRODUCED",
    guard: FROZEN,
    motive:
      "Congelado en 0: adoptar la API de dobles cambia la arquitectura de la suite.",
  },
  // ── §6.2 distribución por carpeta ─────────────────────────────────────────
  {
    row: "A0-06-FOLDERS",
    section: "§6.2",
    metric: "specs en test/unit/ui",
    historical: 163,
    compute: () => folderFiles("test/unit/ui"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "Carpeta foco del programa; crece o decrece por remediación.",
  },
  {
    row: "A0-06-FOLDERS",
    section: "§6.2",
    metric: "LOC en test/unit/ui",
    historical: 29907,
    baseline: 38130,
    compute: () => folderLines("test/unit/ui"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "LOC por carpeta: magnitud no congelable (§31.2), y la remediación de 07/08 debe poder bajarla. Re-anclaje 29907 -> 38130: main@37698363654473011f05310f195d17d767a9691f producia 37339, a 45 lineas del tope de la banda 29907 +- 7477 (37384). La realineacion de la maquina de navegacion con rev. 2.3 de la hoja de ruta FSM suma 791 lineas netas en un unico archivo, test/unit/ui/dashboard/dashboard-navigation-machine.test.ts (3629 -> 4420), y ninguna en otro: la tabla transcrita pasa de 28 a 32 filas y de 113 a 119 ramas de guard con un caso literal por rama (171 -> 202), se agregan los invariantes S14, S15 y el alcance del reclamo, el modelo de historial pasa a llevar la lista de navegaciones pendientes (H1 y H3 medidos) y se suman las trazas de regresion de C-11 y C-11b. Crecimiento intencional y normativo (§16 de la hoja de ruta fija esa ubicacion para la suite): se re-ancla el baseline al valor medido despues de implementar, sin ampliar GROWTH_TOLERANCE, sin tolerancia propia y sin excluir ningun archivo del inventario.",
  },
  {
    row: "A0-06-FOLDERS",
    section: "§6.2",
    metric: "specs en test/architecture (raíz)",
    historical: 78,
    baseline: 99,
    compute: () => folderFiles("test/architecture"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Este PR añade guards de arquitectura; la banda lo absorbe. Re-anclaje 78 -> 99: main@6f2acd6f058f5ca1e0d9987170217c6996bb8851 producia 98 specs, exactamente el tope de la banda 78 +- 20 (98), y DRV V7 suma test/architecture/dashboard-drv-v7-menus-tooltips.test.ts, el guard que ancla la receta del menú (radio 4, superficie blanca solo en claro, sombra Drive), la primitiva de tooltip sin ref, el rail sin title nativo y la exclusión de paneles y diálogos, lo que lleva el valor a 99. Crecimiento intencional dentro de DRV V7: se re-ancla el baseline a 99 sin ampliar GROWTH_TOLERANCE y sin excluir ningun archivo del inventario.",
  },
  {
    row: "A0-06-FOLDERS",
    section: "§6.2",
    metric: "specs en test/unit/infrastructure",
    historical: 93,
    compute: () => folderFiles("test/unit/infrastructure"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Volumen por carpeta: §14 la describe como carpeta heterogénea, y separarla cambiará la cifra legítimamente.",
  },
  {
    row: "A0-06-FOLDERS",
    section: "§6.2",
    metric: "specs en test/unit/contracts",
    historical: 68,
    compute: () => folderFiles("test/unit/contracts"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Volumen por carpeta: contratos estáticos mayormente legítimos (§14) que pueden crecer sin revisión.",
  },
  {
    row: "A0-06-FOLDERS",
    section: "§6.2",
    metric: "specs en test/integration/adapters",
    historical: 56,
    compute: () => folderFiles("test/integration/adapters"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Volumen por carpeta: TEST-GLOBAL-09 debe aumentarlo, de modo que congelarlo penalizaría el programa.",
  },
  {
    row: "A0-06-FOLDERS",
    section: "§6.2",
    metric: "specs en test/architecture/security",
    historical: 17,
    compute: () => folderFiles("test/architecture/security"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "TEST-GLOBAL-02 y 04 añaden contratos aquí.",
  },
  {
    row: "A0-06-FOLDERS",
    section: "§6.2",
    metric: "specs en test/security",
    historical: 10,
    baseline: 14,
    compute: () => folderFiles("test/security"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Volumen por carpeta: TEST-GLOBAL-04 añade prueba negativa aquí y la cifra debe poder subir. Re-anclaje 10 -> 14: main@4830a7d9f90ae78b9d94211e7b924b1860c3bd10 producia 13 specs, exactamente el tope de la banda 10 +- 3 (13), y PR-SEC-10 suma test/security/security-trusted-proxy-client-ip.test.ts, la prueba adversarial de la resolución estructural de proxies confiables (spoofing de XFF y de cabeceras alternativas, buckets por cliente, IPv6, topología desconocida), lo que lleva el valor a 14. Crecimiento intencional dentro de PR-SEC-10: se re-ancla el baseline a 14 sin ampliar la tolerancia y sin excluir ningun archivo del inventario.",
  },
  // ── §6.3 ratio test : producción ──────────────────────────────────────────
  {
    row: "A0-06-RATIOS",
    section: "§6.3",
    metric: "archivos fuente de server/**",
    historical: 226,
    compute: () => productionVolume("server", "files"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "El censo M48 congela esta cifra aparte; aquí se verifica por banda para no triplicar la fuente (TG-R13).",
  },
  {
    row: "A0-06-RATIOS",
    section: "§6.3",
    metric: "LOC de server/**",
    historical: 46081,
    baseline: 58388,
    compute: () => productionVolume("server", "lines"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "LOC de producción, no congelable en este censo. Re-anclaje 46081 -> 58388: main@86903562 producia 56091, a 1511 del tope de la banda 46081 +- 11521 (57602), y la guia publica, el sello de los informes, los avisos y las alertas suman 2297. Crecimiento intencional: valor medido, sin ampliar GROWTH_TOLERANCE.",
  },
  {
    row: "A0-06-RATIOS",
    section: "§6.3",
    metric: "archivos fuente de frontend/src/**",
    historical: 200,
    baseline: 252,
    compute: () => productionVolume("frontend/src", "files"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Volumen de producción: lo gobiernan los PR de producto, no este censo de tests. Re-anclaje 200 -> 252: main@30c7215393f7859d4dbd03dd95c9f3185ec466ed producia 248, a 2 archivos del tope de la banda 200 +- 50 (250). GLOBAL-SEARCH-2 suma 4 archivos de producto (frontend/src/lib/global-search.ts, frontend/src/components/dashboard/DashboardGlobalSearch.tsx, DashboardGlobalSearchDialog.tsx y useDashboardGlobalSearch.ts): la interfaz del superbuscador sobre la API de GLOBAL-SEARCH-1. Crecimiento intencional de producto: se re-ancla el baseline al valor medido despues de implementar, sin ampliar GROWTH_TOLERANCE, sin tolerancia propia y sin excluir ningun archivo del inventario.",
  },
  {
    row: "A0-06-RATIOS",
    section: "§6.3",
    metric: "LOC de frontend/src/**",
    historical: 43276,
    baseline: 54097,
    compute: () => productionVolume("frontend/src", "lines"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "LOC de producción: magnitud que crece con el producto; el censo la observa, no la fija. Re-anclaje 43276 -> 54097: el árbol producía 54095 líneas, en el tope de la banda 43276 +- 10819 (54095). PR-SEC-19j-2 suma frontend/src/app/dashboard/admin/AdminAccountDisableControl.tsx y su montaje en el detalle de usuarios y roles y en el panel de clínica: la interfaz para deshabilitar y reactivar cuentas sobre las rutas de PR-SEC-19i-2. Crecimiento intencional de producto: se re-ancla el baseline al valor medido después de implementar, sin ampliar GROWTH_TOLERANCE y sin excluir ningún archivo del inventario.",
  },
  {
    row: "A0-06-RATIOS",
    section: "§6.3",
    metric: "archivos fuente de shared + drizzle + scripts",
    historical: 33,
    compute: () =>
      ["shared", "drizzle", "scripts"].reduce(
        (sum, root) => sum + productionVolume(root, "files"),
        0,
      ),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Reproduce 33 con el set de extensiones ts|tsx|js|mjs|mts, que es el único que da esa cifra.",
  },
  {
    row: "A0-06-RATIOS",
    section: "§6.3",
    metric: "LOC de shared + drizzle + scripts",
    historical: 9822,
    baseline: 9854,
    compute: () =>
      ["shared", "drizzle", "scripts"].reduce(
        (sum, root) => sum + productionVolume(root, "lines"),
        0,
      ),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "La cifra versionada es 9.854: exactamente 32 LOC más, que son las de shared/ (1 archivo, 32 líneas), contadas en el archivo pero no en el total histórico. Verificable: 9854 - 9822 = 32 = LOC de shared/**.",
  },
  {
    row: "A0-06-RATIOS",
    section: "§6.3",
    metric: "archivos fuente de frontend/e2e/**",
    historical: 123,
    baseline: 156,
    compute: () => sourceFilesUnder(corpus, "frontend/e2e").length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Volumen E2E, no congelable (lo gobierna LIMPIEZA E2E). Re-anclaje 123 -> 156: main@6f2acd6f058f5ca1e0d9987170217c6996bb8851 producia 153 archivos, a uno del tope de la banda 123 +- 31 (154), y DRV V7 suma tres: regression/dashboard-drv-v7-overlays.spec.ts (contratos duros del menú y del tooltip), regression/evidence/dashboard-drv-v7-overlay-fidelity-probe.spec.ts (sonda de evidencia sobre el clasificador V1) y fixtures/drive-ui-reference.v7-overlays.json (referencia Drive de overlays), lo que lleva el valor a 156. Crecimiento intencional dentro de DRV V7: se re-ancla el baseline a 156 sin ampliar GROWTH_TOLERANCE y sin excluir ningun archivo del inventario.",
  },
  {
    row: "A0-06-RATIOS",
    section: "§6.3",
    metric: "LOC de frontend/e2e/**",
    historical: 43756,
    baseline: 54817,
    compute: () =>
      totalLines(corpus, sourceFilesUnder(corpus, "frontend/e2e")),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "LOC de la suite E2E: la gobierna LIMPIEZA E2E y crece por trabajo ajeno a este programa. Re-anclaje 43756 -> 54817: main@067996dc3358c50f7f8e9aa5711a4a97c54a2d75 producia 54695, exactamente el tope de la banda 43756 +- 10939, y C11 suma 122 lineas netas: el spec nuevo regression/dashboard-c11-filter-chips.spec.ts (121), la unica prueba de navegador posible para chips, overflow, foco y geometria porque el repositorio no tiene DOM de test, y su entrada en suites/catalog.ts (1). Crecimiento intencional autorizado por Nico para C11: se re-ancla el baseline al valor medido despues de implementar, sin ampliar GROWTH_TOLERANCE y sin excluir ningun archivo del inventario.",
  },
  {
    row: "A0-06-RATIOS",
    section: "§6.3",
    metric: "LOC de archivos .ts bajo test/**",
    historical: 156700,
    baseline: 196503,
    compute: () => totalLines(corpus, testTypeScriptFiles),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "LOC de la suite: numerador del ratio de §6.3 y magnitud explícitamente no congelable (§31.2). Re-anclaje 156700 -> 196503: main@f30107771c4bc74b0d84309b4ceec1531384acdf producia 195544, a 331 lineas del tope de la banda 156700 +- 39175 (195875). GLOBAL-SEARCH-1 suma 959 lineas netas de test/**: los specs de la API de busqueda global (dominio, forma del SQL generado, rutas con dos clinicas y sesion admin, aislamiento contra PostgreSQL real con 2.000 informes por clinica) y la realineacion de M45, M46 y M48, mas este re-anclaje. Crecimiento intencional: se re-ancla el baseline al valor medido despues de implementar, sin ampliar GROWTH_TOLERANCE, sin tolerancia propia y sin excluir ningun archivo del inventario.",
  },
  // ── §6.4 / §12.1 soporte compartido ───────────────────────────────────────
  {
    row: "A0-06-SUPPORT",
    section: "§6.4",
    metric: "importadores de helpers/tracked-source-files.ts",
    historical: 8,
    baseline: 411,
    compute: () => supportConsumers("test/helpers/tracked-source-files.ts"),
    resolution: "RECLASSIFIED",
    guard: NON_DECREASING,
    motive:
      "TEST-GLOBAL-05A debe subirlo; congelarlo penalizaría el objetivo del programa. Es una métrica de adopción del lector canónico, no un volumen: la banda simétrica 8 ± 2 ponía en rojo cada lote de 05A que superara 10 importadores y dejaba caer a 6 en verde. NON_DECREASING, sin techo: crecer sigue permitido. El histórico 8 es el snapshot de §6.4; el baseline era el piso POST del cierre consolidado 05A: 12 tras el lote 2 (audit-separated-surfaces y audit-study-tracking-gaps), 14 tras el lote 3 (public-professionals-fixture adoption y assertions-quality) y 409 tras el cierre consolidado 05A (14 -> 409: lectores simples, lectores especializados, walkers, soporte compartido y el contrato de inventario de logistics migrados al lector canónico en un único PR). TEST-GLOBAL-09 añade el consumidor repository-testability-blockers, por lo que el piso causal vigente es 410; bajar de 410 rompe el guard. AGENTS.md §4: el censo que el lote rompe causalmente se realinea en el mismo PR sin debilitarlo. C06 (dashboard) añade el consumidor dashboard-c06-collection-selection, que ejecuta el owner useCollectionSelection por el lector canónico: piso causal 411. TEST-GLOBAL-11 revisa este censo (§31.2).",
  },
  {
    row: "A0-06-SUPPORT",
    section: "§6.4",
    metric: "consumidores de helpers/clean7a-dependency-cleanup-scope.ts",
    historical: 11,
    compute: () =>
      supportConsumers("test/helpers/clean7a-dependency-cleanup-scope.ts"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "Consumo de soporte compartido, no congelable.",
  },
  {
    row: "A0-12-DOUBLES",
    section: "§12.1",
    metric: "consumidores de mocks/public-professionals-route.ts",
    historical: 9,
    baseline: 5,
    compute: () => supportConsumers("test/mocks/public-professionals-route.ts"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "El corrector del finding P2 sobre `supportConsumerCensus` (§23) cuenta imports reales (import/require resueltos por path), no menciones textuales del nombre del módulo. La cifra histórica de 9 incluía coincidencias de substring; los 5 consumidores reales son los que realmente importan el módulo (verificado por lectura manual de `git grep -nE 'from [\"\\']\\.\\./mocks/public-professionals-route'`).",
  },
  {
    row: "A0-12-DOUBLES",
    section: "§12.1",
    metric: "consumidores de factories/public-professionals.ts",
    historical: 9,
    baseline: 5,
    compute: () => supportConsumers("test/factories/public-professionals.ts"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Misma causa que mocks/public-professionals-route.ts: el corrector cuenta imports reales, no menciones textuales. La cifra histórica de 9 se apoyaba en substring; los 5 consumidores reales importan el módulo de verdad (verificado por lectura manual de `git grep -nE 'from [\"\\']\\.\\./factories/public-professionals'`).",
  },
  {
    row: "A0-12-DOUBLES",
    section: "§12.1",
    metric: "consumidores de factories/report-access.ts",
    historical: 4,
    compute: () => supportConsumers("test/factories/report-access.ts"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Consumo de dobles compartidos: sube o baja con la remediación, no es invariante.",
  },
  {
    row: "A0-12-DOUBLES",
    section: "§12.1",
    metric: "consumidores de helpers/fastify-app-route-stubs.ts",
    historical: 2,
    compute: () => supportConsumers("test/helpers/fastify-app-route-stubs.ts"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Sobre-especialización declarada en §12.1: 762 LOC para 2 consumidores.",
  },
  {
    row: "A0-12-DOUBLES",
    section: "§12.1",
    metric: "consumidores de fixtures/dashboard-operational-contract.ts",
    historical: 1,
    compute: () =>
      supportConsumers("test/fixtures/dashboard-operational-contract.ts"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "Sobre-especialización declarada en §12.1.",
  },
  // ── §7.1 censo bruto ──────────────────────────────────────────────────────
  {
    row: "A0-07-RAW",
    section: "§7.1",
    metric: "specs que importan node:fs",
    historical: 410,
    baseline: 123,
    compute: () => coupling.rawSignals["node:fs"] ?? -1,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "TEST-GLOBAL-05A debe reducirlo migrando al lector canónico: banda, no igualdad. Cierre consolidado 05A: 405 -> 123 sobre main@4e5491ec (el histórico 410 es el snapshot de §7.1). Los 123 restantes importan node:fs por E/S que no es lectura de source (existencia, stat, listados de un solo nivel, fixtures temporales, bytes crudos hasheados) o por el contrato hermético declarado de un spec; se re-ancla la banda al valor POST sin ampliar GROWTH_TOLERANCE ni cambiar el detector.",
  },
  {
    row: "A0-07-RAW",
    section: "§7.1",
    metric: "specs con readdirSync",
    historical: 82,
    baseline: 18,
    compute: () => coupling.rawSignals.readdirSync ?? -1,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Señal física, objetivo de reducción de 05A. Cierre consolidado 05A: 83 -> 18 sobre main@4e5491ec, porque los walkers recursivos delegan en listSourceFiles del helper canónico; los 18 restantes son listados de un solo nivel, estructura de directorios o árboles temporales. Se re-ancla la banda al valor POST sin ampliar GROWTH_TOLERANCE ni cambiar el detector.",
  },
  {
    row: "A0-07-RAW",
    section: "§7.1",
    metric: "specs con node:child_process",
    historical: 25,
    compute: () => coupling.rawSignals["node:child_process"] ?? -1,
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "Señal de determinismo (§13), no congelable.",
  },
  // ── §7.2 buckets fs × runtime ─────────────────────────────────────────────
  {
    row: "A0-07-BUCKETS",
    section: "§7.2",
    metric: "specs que leen filesystem y nunca ejecutan runtime",
    historical: 351,
    baseline: 362,
    compute: () => classification.byBucket.FILESYSTEM_ONLY,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "El scratchpad de A.4 no es recuperable. La definición versionada llama 'runtime' sólo al import estático de producción resuelto por path (server|frontend|shared|drizzle|scripts) y cuenta `.inject(` como runtime en MIXED, no aquí; eso mueve archivos entre FILESYSTEM_ONLY y FILESYSTEM_AND_RUNTIME. Los totales siguen particionando los 562 specs.",
  },
  {
    row: "A0-07-BUCKETS",
    section: "§7.2",
    metric: "specs que ejecutan runtime y no leen filesystem",
    historical: 89,
    baseline: 113,
    compute: () => classification.byBucket.RUNTIME_ONLY,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Reproduce la cifra del Anexo con la definición versionada. Re-anclaje 89 -> 113: main@3d7781079bf6059cdceac4dff6f8e239f5601e8f producia 112, exactamente el tope de la banda 89 +- 23 (112), y SEC-09D suma test/unit/infrastructure/storage-orphan-inventory.test.ts, un único spec que ejecuta producción real sin leer filesystem (el clasificador y el recorrido paginado del inventario de Storage con un puerto simulado, el adaptador de listV2 sobre un cliente de Storage simulado y la ruta de mantenimiento con inject), lo que lleva el valor a 113. Crecimiento intencional: se re-ancla el baseline al valor medido sin ampliar GROWTH_TOLERANCE y sin excluir ningun archivo del inventario.",
  },
  {
    row: "A0-07-BUCKETS",
    section: "§7.2",
    metric: "specs MIXED estructural (filesystem y runtime)",
    historical: 59,
    baseline: 49,
    compute: () => classification.byBucket.FILESYSTEM_AND_RUNTIME,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Misma causa que FILESYSTEM_ONLY: la resolución de imports por path es más estricta que la señal textual del scratchpad.",
  },
  {
    row: "A0-07-BUCKETS",
    section: "§7.2",
    metric: "specs sólo con import dinámico",
    historical: 61,
    baseline: 75,
    compute: () => classification.byBucket.DYNAMIC_IMPORT_ONLY,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "La definición versionada exige que el `import()` dinámico apunte a un path de producción; un `import()` de soporte ya no cuenta como runtime. Re-anclaje 59 -> 75: el árbol producía 74, al tope de la banda 59 +- 15. PR-SEC-10 suma dos specs que cargan el router sólo por import dinámico porque deben fijar el entorno antes de importar (el techo global de profesionales públicos contra PostgreSQL real con dos instancias y el fallo cerrado del store). Crecimiento intencional: se re-ancla el baseline al valor medido, sin ampliar la tolerancia ni excluir ningún archivo del inventario.",
  },
  {
    row: "A0-07-BUCKETS",
    section: "§7.2",
    metric: "specs sin ninguna de las dos señales",
    historical: 2,
    baseline: 6,
    compute: () => classification.byBucket.NEITHER,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Resto de la partición: se mueve por arrastre de los tres buckets anteriores, cuya definición versionada ya está declarada. No tiene causa propia y su valor absoluto es marginal.",
  },
  // ── §7.3 clasificación por poder del oracle ───────────────────────────────
  {
    row: "A0-07-ORACLE",
    section: "§7.3",
    metric: "archivos ACCIDENTAL_COUPLING_CANDIDATE",
    historical: 137,
    baseline: 66,
    compute: () => coupling.byClass.ACCIDENTAL_COUPLING_CANDIDATE.files,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "El clasificador versionado exige DOS condiciones para candidato: oracle dominado por substring (>= 80 %) Y afirmación de comportamiento de navegador (§19). El scratchpad marcaba candidatos sin la segunda condición, de modo que su pool era mayor; los que aquí no la cumplen caen en UNKNOWN_REQUIRES_REVIEW, que es adjudicable por TEST-GLOBAL-06 sin perder ninguno.",
  },
  {
    row: "A0-07-ORACLE",
    section: "§7.3",
    metric: "tests ACCIDENTAL_COUPLING_CANDIDATE",
    historical: 1042,
    baseline: 623,
    compute: () => coupling.byClass.ACCIDENTAL_COUPLING_CANDIDATE.tests,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Consecuencia directa del criterio de dos condiciones: al exigirse además afirmación de comportamiento, los tests de los archivos que no la cumplen salen del pool junto con ellos.",
  },
  {
    row: "A0-07-ORACLE",
    section: "§7.3",
    metric: "archivos RUNTIME_BEHAVIOURAL",
    historical: 151,
    baseline: 191,
    compute: () => coupling.byClass.RUNTIME_BEHAVIOURAL.files,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "La definición versionada exige import de producción resoluble, no la mera presencia de `await import(`. Re-anclaje 150 -> 191: main@151bb648a0e191a4e720a91dd6ccc22f9a964d35 producia 188, exactamente el tope de la banda 150 +- 38 (188), y PR-SEC-16 suma tres specs que ejecutan produccion real: report-storage-compensation-log.test.ts (el adaptador sanitizado de compensacion), report-upload-rollback-simulation.test.ts (el runner transaccional y el servicio reales sobre un motor en memoria) y test/integration/app/report-upload-persistence-postgres.test.ts (el runner real contra PostgreSQL aislado), lo que lleva el valor a 191. Crecimiento intencional: se re-ancla el baseline al valor medido sin ampliar GROWTH_TOLERANCE y sin excluir ningun archivo del inventario.",
  },
  {
    row: "A0-07-ORACLE",
    section: "§7.3",
    metric: "archivos LEGITIMATE_GUARD",
    historical: 95,
    baseline: 55,
    compute: () => coupling.byClass.LEGITIMATE_GUARD.files,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Aquí LEGITIMATE_GUARD exige las dos propiedades de §16 juntas: auto-discovery por walker Y assertion fail-closed. Un guard con walker pero sin assertion fail-closed ya no se declara legítimo por su forma.",
  },
  {
    row: "A0-07-ORACLE",
    section: "§7.3",
    metric: "archivos UNKNOWN_REQUIRES_REVIEW",
    historical: 2,
    baseline: 164,
    compute: () => coupling.byClass.UNKNOWN_REQUIRES_REVIEW.files,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Clase deliberadamente fail-open hacia la revisión humana: todo spec que el clasificador no puede adjudicar con evidencia cae aquí en vez de recibir una etiqueta optimista. Por eso absorbe la diferencia de las otras clases.",
  },
  {
    row: "A0-07-ORACLE",
    section: "§7.3",
    metric: "archivos candidatos concentrados en test/unit/ui",
    historical: 122,
    baseline: 65,
    compute: () =>
      coupling.candidateConcentration.find(
        (entry) => entry.folder === "test/unit/ui",
      )?.files ?? 0,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Se mueve con el pool. El hallazgo cualitativo se conserva y se verifica aparte: la concentración en test/unit/ui sigue siendo dominante.",
  },
  // ── §8.1 / §8.2 oracle débil ──────────────────────────────────────────────
  {
    row: "A0-08-SUBSTRING",
    section: "§8.2",
    metric: "assertions assert.ok(x.includes(...))",
    historical: 6262,
    compute: () =>
      countOccurrences(
        corpus,
        specs,
        /assert\.ok\([A-Za-z0-9_.]*\.includes\(/g,
      ),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Volumen de assertions de forma substring: 07 y 08 deben reducirlo, así que no se congela.",
  },
  {
    row: "A0-08-SUBSTRING",
    section: "§8.2",
    metric: "assertions assert.equal(x.includes(...), …)",
    historical: 1522,
    compute: () =>
      countOccurrences(
        corpus,
        specs,
        /assert\.equal\([A-Za-z0-9_.]*\.includes\(/g,
      ),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Volumen de assertions de forma substring: 07 y 08 deben reducirlo, así que no se congela.",
  },
  {
    row: "A0-08-SUBSTRING",
    section: "§8.1",
    metric: "specs con cero assert.*",
    historical: 0,
    compute: () =>
      classification.specs.filter((spec) => spec.assertions === 0).length,
    resolution: "REPRODUCED",
    guard: FROZEN,
    // Un spec sin assertions es un test sin oracle: pasa siempre.
    motive: "Congelado en 0: un spec sin oracle es verde perpetuo por diseño.",
  },
  {
    row: "A0-08-SUBSTRING",
    section: "§8.1",
    metric: "specs con densidad < 1 assert/test",
    historical: 21,
    baseline: 14,
    compute: () =>
      classification.specs.filter(
        (spec) => spec.tests > 0 && spec.assertions / spec.tests < 1,
      ).length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Los 21 históricos usan wrappers de assertion y sí asertan (§8.1): no son deuda y su número puede variar. Las mutation proofs de TEST-GLOBAL-04 agregan assertions reales y sacan specs del bucket: main previo a response-disclosure producía 16; response-disclosure (#1780) lo lleva 16 -> 15 y rate-limit-isolation 15 -> 14. La caída deriva de assertions reales, no de wrappers: se re-ancla el baseline a 14 sin cambiar GROWTH_TOLERANCE, sin excluir ningún spec y sin debilitar el detector.",
  },
  {
    row: "A0-08-SUBSTRING",
    section: "§8.2",
    metric: "archivos con oracle dominado por substring y sin runtime",
    historical: 157,
    baseline: 101,
    compute: () => coupling.substringDominatedPool.files.length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "El umbral versionado es explícito (SUBSTRING_DOMINANCE = 0,8 sobre el total de assert.* del archivo) y excluye además los specs con import dinámico de producción, que el scratchpad contaba como 'sin runtime'.",
  },
  {
    row: "A0-08-SUBSTRING",
    section: "§8.2",
    metric: "tests en el pool dominado por substring",
    historical: 1264,
    baseline: 796,
    compute: () => coupling.substringDominatedPool.tests,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Consecuencia del umbral explícito (0,8) y de la exclusión de los specs con import dinámico de producción: los tests siguen a sus archivos, de modo que la diferencia es la misma que la de la cifra de archivos.",
  },
  // ── §9.2 / §9.3 referencias a paths ───────────────────────────────────────
  {
    row: "A0-09-PATHS",
    section: "§9.3",
    metric: "referencias literales a paths del repo desde test/**",
    historical: 3229,
    baseline: 3597,
    compute: () => paths.totals.occurrences,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "El censo versionado declara su gramática: literal entre comillas cuya primera componente es una raíz real del repo (server|frontend|shared|drizzle|scripts|test|docs|.github). Reconoce también paths de docs/** y .github/**, que el scratchpad no recogía, de ahí el total mayor.",
  },
  {
    row: "A0-09-PATHS",
    section: "§9.3",
    metric: "paths únicos referenciados",
    historical: 732,
    baseline: 834,
    compute: () => paths.totals.uniquePaths,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Misma gramática ampliada que el total de referencias: al reconocer docs/** y .github/**, aparecen paths únicos que el censo original no recogía. La diferencia es de alcance declarado, no del árbol.",
  },
  {
    row: "A0-09-PATHS",
    section: "§9.3",
    metric: "paths únicos inexistentes",
    historical: 109,
    baseline: 145,
    compute: () => paths.totals.missingPaths,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "La existencia se resuelve contra el árbol tracked distinguiendo archivo de directorio; el scratchpad no declaraba ese criterio. La mayoría sigue siendo legítima (assertions de ausencia e inputs sintéticos, §9.3); el subconjunto peligroso se mide aparte, abajo.",
  },
  {
    row: "A0-09-PATHS",
    section: "§9.2",
    metric: "paths muertos en requiredTestEvidence del registro IDOR",
    historical: 11,
    compute: () =>
      staleRegistryEvidence(
        corpus,
        "test/architecture/security/security-cross-tenant-idor-contract.test.ts",
        "requiredTestEvidence",
      ).length,
    resolution: "REPRODUCED",
    guard: NON_INCREASING,
    // P0 abierto (TG-R02). Sólo puede bajar; TEST-GLOBAL-02 lo lleva a 0.
    motive:
      "Invariante de no-regresión: una entrada muerta más en un registro de evidencia de seguridad exige revisión humana inmediata.",
  },
  // ── §11 prueba negativa ───────────────────────────────────────────────────
  {
    row: "A0-11-MUTATION",
    section: "§11",
    metric: "specs con harness de mutación en memoria",
    historical: 9,
    // Historical anchor 57; f911209d already measured 66 (+9 accumulated
    // TEST-GLOBAL-08/frontend drift). The eight public G06-P strengthens add
    // exactly +8, so the current measured value is 74. Detector and tolerance
    // remain unchanged.
    baseline: 74,
    compute: () =>
      classification.specs.filter((spec) => spec.hasMutationHarness).length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "La detección versionada es textual (mutación de una variable de source por `.replace(`) y alcanza 2 archivos que el recuento manual de §11 no listaba: el histórico 9 pasó a 11 al reclasificar. Es una cota superior honesta: el criterio de §11 —mutar, evaluar y exigir rojo— sólo se confirma por lectura. Desde 01B el programa añadió harnesses reales: IDOR (02, #1763), runner Playwright (03, #1765), redacción de logs (04, #1766) y configuración de cookies de sesión en env.ts (04); el árbol de ese momento produjo 15. Crecimiento intencional, re-anclado sin ampliar la tolerancia ni excluir ningún spec del detector. Re-anclaje 15 -> 20: con el baseline anterior 15, main@cf088f3edbfb972b8b0941104a17fac57c5cc713 ya producia 19 specs detectados (tope de la banda 15 +- 4) y el mutation proof cross-auth de TEST-GLOBAL-04 (security-cross-auth-surface-boundaries) lleva el valor a 20. Crecimiento intencional dentro de TEST-GLOBAL-04: se re-ancla el baseline a 20 sin ampliar GROWTH_TOLERANCE y sin excluir ningun spec del detector. Re-anclaje 20 -> 26: con el baseline anterior 20, main@f555aa2710f1003caa0460d25b95fc8f2f7d65ac ya producia 25 specs detectados (tope de la banda 20 +- 5) y el mutation proof de validation cut-off de TEST-GLOBAL-04 (security-validation-cutoff-boundaries) lleva el valor a 26. Crecimiento intencional dentro de TEST-GLOBAL-04: se re-ancla el baseline a 26 sin ampliar GROWTH_TOLERANCE y sin excluir ningun spec del detector. Re-anclaje 26 -> 42: con el baseline anterior 26, main@36ef743aabf0863100cd35a19a4e86e055bf8e68 producia 27 specs detectados (dentro de la banda 26 +- 7) y las mutation proofs en memoria de TEST-GLOBAL-07 sobre los 16 STRENGTHEN de U(07/dashboard) (Anexo C.11) llevan el valor a 42: el detector textual reconoce 15 de las 16, porque accessibility-focus-aria muta una variable cuyo nombre no empieza por los prefijos del detector. Crecimiento intencional dentro de TEST-GLOBAL-07: se re-ancla el baseline a 42 sin ampliar GROWTH_TOLERANCE y sin excluir ningun spec del detector. Re-anclaje 42 -> 57: con el baseline anterior 42, main@78e00ecaa8f3f0ba7b5d626f7e858fcd5c58c884 producia 42 specs detectados y las mutation proofs en memoria de TEST-GLOBAL-08 sobre los 15 STRENGTHEN de U(08/admin) (Anexo C.11) llevan el valor a 57, fuera de la banda 42 +- 11. Crecimiento intencional dentro de TEST-GLOBAL-08 admin: se re-ancla el baseline a 57 sin ampliar GROWTH_TOLERANCE y sin excluir ningun spec del detector.",
  },
  {
    row: "A0-11-MUTATION",
    section: "§11",
    metric: "specs con assert.rejects(",
    historical: 46,
    baseline: 59,
    compute: () => filesMatching(corpus, specs, /assert\.rejects\(/).length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Volumen de prueba negativa; debe poder crecer (04 lo aumenta). Re-anclaje 46 -> 59: main@25c0b3220da895addd31e02fd79172da43a78d1c producia 58, el tope exacto de la banda 46 +- 12 (58); public-professionals-cache.test.ts suma un spec que verifica que la cache no guarda una carga fallida. Crecimiento intencional: valor medido, sin ampliar GROWTH_TOLERANCE y sin excluir specs.",
  },
  {
    row: "A0-11-MUTATION",
    section: "§11",
    metric: "specs con assert.throws(",
    historical: 22,
    baseline: 38,
    compute: () => filesMatching(corpus, specs, /assert\.throws\(/).length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Volumen de prueba negativa, no congelable. El ancla histórica era 29 tras 04/no-store; antes de esta PR el corpus ya había acumulado 37 specs con assert.throws(. TEST-GLOBAL-08/frontend añade exactamente +1 mediante G06-F01 (frontend-auth-context.test.ts), y el ancla vigente queda en 38. Se distingue el drift pre-PR de su delta verificable, sin ampliar la tolerancia ni cambiar el detector.",
  },
  {
    row: "A0-11-MUTATION",
    section: "§11",
    metric: "specs con assert.doesNotMatch(",
    historical: 90,
    compute: () =>
      filesMatching(corpus, specs, /assert\.doesNotMatch\(/).length,
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "Volumen de prueba negativa, no congelable.",
  },
  {
    row: "A0-11-MUTATION",
    section: "§11",
    metric: "specs con assert.equal(x, false)",
    historical: 267,
    baseline: 246,
    compute: () =>
      filesMatching(corpus, specs, /assert\.equal\([^,]+,\s*false\)/).length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "La forma versionada exige el literal `false` en la misma línea de la llamada; las escritas en varias líneas no se cuentan. Diferencia de definición, no del árbol.",
  },
  {
    row: "A0-11-MUTATION",
    section: "§11",
    metric: "tests nombrados con semántica fail-closed",
    historical: 130,
    baseline: 358,
    compute: () =>
      classification.specs.reduce(
        (sum, spec) => sum + spec.failClosedTestNames.length,
        0,
      ),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "El vocabulario versionado es explícito y bilingüe (fail-closed, mutación, nunca, rechaza, rompe, refuses, breaks) y por eso reconoce más nombres que el recuento original. El ancla histórica era 180; antes de esta PR el corpus ya había acumulado 225 nombres reconocidos. TEST-GLOBAL-08/frontend aporta exactamente +1 mediante G06-F09 (frontend-login-page.test.ts, nombre con 'never') y deja el ancla vigente en 226. Se distingue el drift pre-PR de su delta verificable, sin ampliar la tolerancia ni excluir specs. Re-anclaje 226 -> 285 (GLOBAL-SEARCH-3A): main@87c2b6cc5aee9fcbd3e36d4e6787ed54e2e219cb producia 283, el tope exacto de la banda 226 +- 57 (283); esta PR suma exactamente +2 en frontend-global-search-pager.test.ts ('nunca mas de una ventana por entidad' y 'nunca aparece dos veces', ambos verifican rechazos reales del paginador) y deja el valor medido en 285. Sin ampliar GROWTH_TOLERANCE ni excluir specs. Re-anclaje 285 -> 358: main@25c0b3220da895addd31e02fd79172da43a78d1c producia 357 el tope de la banda vigente; public-professionals-cache.test.ts suma +1 ('sobre el techo se rechazan consultas nuevas con 429'). Valor medido, sin ampliar la tolerancia ni excluir specs.",
  },
  // ── §13 determinismo ──────────────────────────────────────────────────────
  {
    row: "A0-13-ENV",
    section: "§13",
    metric: "specs que mutan process.env",
    historical: 11,
    baseline: 20,
    compute: () =>
      classification.specs.filter((spec) => spec.mutatesProcessEnv).length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Señal de determinismo, acotada a orden intra-archivo (§13.2). Re-anclaje 11 -> 15 (GLOBAL-SEARCH-3C): main@c8f530a9e96a5a251ea2bf1aa529d4d8fa7443b7 producía 13 dentro de la banda 11 +- 3 (tope 14); esta PR suma exactamente +2 con global-search-rate-limit.fastify.test.ts y global-search-rate-limit-postgres.fastify.test.ts, que fijan con `??=` el entorno sintético antes de importar `server/lib/env.ts`, igual que las suites de búsqueda vecinas, y deja el valor medido en 15. Sin ampliar GROWTH_TOLERANCE ni excluir specs. Re-anclaje 15 -> 20 (SEC-09B): main@528e8050e79c3a2a3ead7a4742a9b24c42b0214c producia 19, exactamente el tope de la banda 15 +- 4, y esta PR suma audit-log-transaction-columns.test.ts, que fija DATABASE_URL a un puerto inalcanzable con una sola conexion para demostrar que la auditoria transaccional no pide una segunda conexion al pool (el bloqueo que un review detecto con DATABASE_MAX_CONNECTIONS=1), y restaura el entorno al terminar; el valor medido queda en 20, sin ampliar GROWTH_TOLERANCE ni excluir specs.",
  },
  {
    row: "A0-13-ENV",
    section: "§13.2",
    metric: "specs que mutan process.env sin restaurar",
    historical: 8,
    baseline: 3,
    compute: () =>
      classification.specs.filter(
        (spec) => spec.mutatesProcessEnv && !spec.restoresProcessEnv,
      ).length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "La detección de restauración versionada acepta `delete process.env.X` o un bloque `finally`; el conteo histórico no declaraba su criterio. La cifra vigente que produce el tooling es 3, y las 8 del Anexo corresponden a la lectura manual: la diferencia es de definición, y el hallazgo de §13.2 (riesgo acotado a intra-archivo) no cambia.",
  },
  {
    row: "A0-13-READERS",
    section: "§13.1",
    metric: "specs con lector propio",
    historical: 283,
    baseline: 40,
    compute: () =>
      classification.specs.filter((spec) => spec.definesOwnReader).length,
    resolution: "RECLASSIFIED",
    guard: NON_INCREASING,
    motive:
      "A.0 ya declara que un grep simple devuelve 281; el tooling reproduce exactamente esa cifra auditable, no la derivada del scratchpad. Diferencia declarada: 2 archivos. TEST-GLOBAL-05A: es deuda (TG-R09), no volumen, y pasa de banda a NON_INCREASING: la banda de 25 % dejaba crecer 70 lectores ad hoc en verde y ponía en rojo una migración legítima de más de 71. El lote 1 de 05A migra al lector canónico los specs public-professionals-fixture file-scope y helper-boundaries: 281 -> 279, re-anclado al valor vigente. Lote 2: audit-separated-surfaces y audit-study-tracking-gaps, 279 -> 277, re-anclado al valor POST para que revertir una migración completada rompa el guard. Lote 3: public-professionals-fixture adoption y assertions-quality, 277 -> 275, re-anclado al valor POST. Cierre consolidado 05A: 275 -> 40, re-anclado al valor POST; los 40 restantes definen adaptadores con nombre legado que delegan en readSourceFile/listSourceFiles (quita de BOM, resolución por basename, walkers con filtros propios) y siguen contando porque el detector es por nombre.",
  },
  {
    row: "A0-13-READERS",
    section: "§13.1",
    metric: "specs que definen su propio walker de árbol",
    historical: 18,
    baseline: 10,
    compute: () => ownReaderFiles("walk"),
    resolution: "RECLASSIFIED",
    guard: NON_INCREASING,
    motive:
      "Mismo caso: A.0 declara que el grep simple devuelve 17. El tooling reproduce la cifra auditable. TEST-GLOBAL-05A: walker ad hoc = deuda (TG-R09), NON_INCREASING; puede bajar sin editar la fila y no puede crecer. Cierre consolidado 05A: 17 -> 10, re-anclado al valor POST; los 10 restantes son adaptadores llamados walk que delegan la recursión en listSourceFiles.",
  },
  {
    row: "A0-13-READERS",
    section: "§13.1",
    metric: "specs que normalizan CRLF a mano",
    historical: 295,
    baseline: 16,
    compute: () =>
      classification.specs.filter((spec) => spec.normalizesCrlf).length,
    resolution: "RECLASSIFIED",
    guard: NON_INCREASING,
    motive:
      "Mismo caso: A.0 declara que el grep simple devuelve 279. El tooling reproduce la cifra auditable. TEST-GLOBAL-05A: normalizar CRLF a mano duplica el lector canónico (TG-R16) y pasa a NON_INCREASING. Bajo la banda la cifra subió de 279 a 285 entre 01B y main@ed6bf532 sin poner el censo en rojo: esa regresión se declara aquí y desde este ancla no puede crecer. Lote 1 de 05A: 285 -> 284, porque helper-boundaries deja de normalizar a mano y lee por el lector canónico. Lote 2: 284 -> 282, los dos specs audit migrados dejan de normalizar a mano; re-anclado al valor POST. Lote 3: 282 -> 280, los specs public-professionals-fixture adoption y assertions-quality dejan de normalizar a mano; re-anclado al valor POST. Cierre consolidado 05A: 280 -> 16, re-anclado al valor POST; los 16 restantes escriben CRLF como dato (multipart, MIME, fixtures de mutación) o normalizan la entrada de un evaluador, no una lectura de source.",
  },
  {
    row: "A0-13-READERS",
    section: "§13.1",
    metric: "specs que leen filesystem sin normalizar CRLF",
    historical: 36,
    baseline: 116,
    compute: () =>
      classification.specs.filter(
        (spec) => spec.readsFilesystemWithoutCrlfNormalization,
      ).length,
    resolution: "RECLASSIFIED",
    guard: NON_INCREASING,
    motive:
      "El tooling define 'lee filesystem' como importar node:fs (la señal de §7.1, 410 archivos); el scratchpad usaba un subconjunto no declarado. Con la definición escrita, la cifra vigente es mayor y recomputable. TEST-GLOBAL-05A: la señal la calcula el tooling sobre la lectura DIRECTA por node:fs; lo leído por el lector canónico ya sale normalizado y no es deuda, pero un spec que conserve una lectura directa sin normalizar sigue contando. NON_INCREASING. Vigente previo 131 (la banda ocultaba la deriva desde 136); lote 1 de 05A: 131 -> 130, porque file-scope leía sin normalizar. Cierre consolidado 05A: 130 -> 117, re-anclado al valor POST. Re-anclaje 117 -> 116 (2026-12-31): frontend-report-upload-modal dejó de importar node:fs al retirarse UploadReportModal.",
  },
  {
    row: "A0-13-READERS",
    section: "§13.1",
    metric: "specs que definen su propio lector read",
    historical: 216,
    compute: () => ownReaderFiles("read"),
    resolution: "REPRODUCED",
    guard: NON_INCREASING,
    motive:
      "05A debe reducirlo migrando al lector canónico: NON_INCREASING, puede bajar sin editar la fila y no puede crecer.",
  },
  {
    row: "A0-13-READERS",
    section: "§13.1",
    metric: "specs que definen su propio lector readSource",
    historical: 65,
    baseline: 20,
    compute: () => ownReaderFiles("readSource"),
    resolution: "RECLASSIFIED",
    guard: NON_INCREASING,
    motive:
      "Reproducía el histórico 65. El lote 1 de TEST-GLOBAL-05A migra al lector canónico los dos specs public-professionals-fixture que definían readSource: 65 -> 63, re-anclado al valor vigente sin cambiar el detector. Lote 2: audit-separated-surfaces y audit-study-tracking-gaps, 63 -> 61, re-anclado al valor POST. Lote 3: public-professionals-fixture adoption y assertions-quality, 61 -> 59, re-anclado al valor POST. Cierre consolidado 05A: 59 -> 20, re-anclado al valor POST. NON_INCREASING: la deuda de lectores ad hoc no puede crecer y su reducción no exige editar la fila.",
  },
  // ── §20 censos congelados ─────────────────────────────────────────────────
  {
    row: "A0-20-FROZEN",
    section: "§20",
    metric: "assertions de censo congelado (.length, n) — archivo completo",
    historical: 498,
    compute: () => countOccurrences(corpus, specs, /\.length,\s*[0-9]+/g),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Cifra operativa de TEST-GLOBAL-11 (TG-A13). Debe bajar cuando 11 consolide: banda, no igualdad.",
  },
  {
    row: "A0-20-FROZEN",
    section: "§20",
    metric: "archivos con assertions de censo congelado",
    historical: 134,
    compute: () => filesMatching(corpus, specs, /\.length,\s*[0-9]+/).length,
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "Mismo motivo que la cifra de assertions.",
  },
  {
    row: "A0-20-REGISTRIES",
    section: "§20",
    metric: "specs con registry literal declarado en el propio test",
    historical: 75,
    baseline: 135,
    compute: () =>
      filesMatching(corpus, specs, /const\s+[A-Z][A-Z0-9_]*\s*(?::[^=]+)?=\s*\[/)
        .length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "La forma versionada reconoce el registry tipado (`const X: T[] = [`) además del literal desnudo, de modo que detecta más archivos que el censo original. Ampliar la detección de un patrón que TEST-GLOBAL-11 debe auditar es conservador, no laxo. Re-anclaje 106 -> 135: main@151bb648a0e191a4e720a91dd6ccc22f9a964d35 producia 133, exactamente el tope de la banda 106 +- 27 (133), y PR-SEC-16 suma dos specs con un registry literal propio: la realineacion de report-route-service.test.ts declara SCOPE_KEYS (las claves del scope transaccional que separa los overrides) y el spec contra PostgreSQL real declara ALLOWED_DATABASES (las unicas bases aisladas aceptadas), lo que lleva el valor a 135. Crecimiento intencional: se re-ancla el baseline al valor medido sin ampliar GROWTH_TOLERANCE y sin excluir ningun archivo del inventario.",
  },
  // ── §14–§16, §19, §22, §23 capas y ownership ──────────────────────────────
  {
    row: "A0-14-LAYERS",
    section: "§14",
    metric: "porcentaje de test/unit/domain que toca filesystem",
    historical: 3,
    baseline: 4,
    compute: () => filesystemShare("test/unit/domain"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "1 de 27 archivos redondea a 4 % con redondeo aritmético; el Anexo truncaba. El hecho —`unit/domain` es el modelo a seguir— no cambia.",
  },
  {
    row: "A0-14-LAYERS",
    section: "§14",
    metric: "porcentaje de test/unit/ui que toca filesystem",
    historical: 96,
    baseline: 97,
    compute: () => filesystemShare("test/unit/ui"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "158 de 163 archivos es 96,9 %, que el tooling redondea a 97 % mientras el Anexo truncaba a 96 %. Diferencia de redondeo declarada: el hallazgo —unit/ui es la carpeta más acoplada al source— no cambia.",
  },
  {
    row: "A0-14-LAYERS",
    section: "§14",
    metric: "porcentaje de test/unit/application que toca filesystem",
    historical: 48,
    compute: () => filesystemShare("test/unit/application"),
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Proporción por capa: describe la naturaleza de unit/application (§14), no un límite contractual.",
  },
  {
    row: "A0-15-INTEGRATION",
    section: "§15",
    metric: "specs de integración",
    historical: 58,
    baseline: 74,
    compute: () => specsUnder("test/integration").length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "TEST-GLOBAL-09 debe aumentarlo poblando repositorios y servicios externos: congelarlo sería contradictorio. Re-anclaje 58 -> 74: el árbol producía 73, exactamente el tope de la banda 58 +- 15, y PR-SEC-10 suma test/integration/app/login-rate-limit-reset-postgres.test.ts, el spec contra PostgreSQL real (portal_vetneb_ci) del reset administrativo del techo por identificador, lo que lleva el valor a 74. Crecimiento intencional: se re-ancla el baseline al valor medido, sin ampliar la tolerancia ni excluir ningún archivo del inventario.",
  },
  {
    row: "A0-15-INTEGRATION",
    section: "§15",
    metric: "tests de integración",
    historical: 590,
    baseline: 770,
    compute: () =>
      classification.specs
        .filter((spec) => spec.path.startsWith("test/integration/"))
        .reduce((sum, spec) => sum + spec.tests, 0),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "El tooling cuenta `test(` de primer nivel por línea (el criterio de §6.1, 4.530); el recuento original de §15 incluía además subtests anidados. Criterio declarado y uniforme en todo este censo. Re-anclaje 615 -> 770: con el baseline 615, main@3bb5056c ya producia 748 tests (tope de la banda 769) y los 22 casos de H-06 en admin-distributed-lockout llevan el valor a 770. Crecimiento intencional: se re-ancla sin ampliar GROWTH_TOLERANCE y sin excluir ningun spec.",
  },
  {
    row: "A0-15-INTEGRATION",
    section: "§15",
    metric:
      "controllers de integración con forma real de integración (de 56)",
    historical: 52,
    compute: () =>
      classification.specs.filter(
        (spec) =>
          spec.path.startsWith("test/integration/adapters/controllers/") &&
          (spec.usesHttpInjection ||
            spec.usesDynamicImport ||
            spec.executesRuntime),
      ).length,
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Los 4 restantes son estáticos y están mal ubicados (§15); su corrección no pertenece a 01B.",
  },
  {
    row: "A0-16-GUARDS",
    section: "§16",
    metric: "guards de arquitectura que leen filesystem",
    historical: 93,
    compute: () =>
      classification.specs.filter(
        (spec) =>
          spec.path.startsWith("test/architecture/") && spec.readsFilesystem,
      ).length,
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Correcto por diseño: el árbol es el objeto del contrato (§16). Este PR añade guards que también lo leen.",
  },
  {
    row: "A0-19-UI",
    section: "§19",
    metric: "specs de test/unit/ui que leen source",
    historical: 158,
    compute: () =>
      classification.specs.filter(
        (spec) =>
          spec.path.startsWith("test/unit/ui/") && spec.readsFilesystem,
      ).length,
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "Foco de remediación de 07 y 08: debe bajar.",
  },
  {
    row: "A0-22-STATUS",
    section: "§22",
    metric: "assertions de status 2xx (200 y 201)",
    historical: 312,
    baseline: 498,
    compute: () => statusAssertions("200") + statusAssertions("201"),
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "La gramática versionada cuenta `status`/`statusCode` seguidos del código en la misma assertion; captura 4 casos de 200 que el censo original no recogía. El hallazgo de §22 —el error-path domina— se conserva y se verifica aparte. Re-anclaje 316 -> 396: main@528e8050e79c3a2a3ead7a4742a9b24c42b0214c producia 395, exactamente el tope de la banda 316 +- 79 (395), y SEC-09B suma una assertion de 201 en admin-reports.fastify.test.ts: un commit ambiguo que resulta haberse aplicado ahora responde 201 en lugar de un error, y el test lo fija, lo que lleva el valor a 396. Crecimiento intencional: se re-ancla el baseline al valor medido sin ampliar GROWTH_TOLERANCE y sin excluir ningun archivo del inventario. Re-anclaje 396 -> 498: main@25c0b3220da895addd31e02fd79172da43a78d1c producia 492, a 3 del tope de la banda 396 +- 99 (495); las pruebas de cache y techo de profesionales publicos suman 6. Mismo criterio: valor medido, sin ampliar GROWTH_TOLERANCE.",
  },
  {
    row: "A0-23-OWNERSHIP",
    section: "§23",
    metric: "archivos de test que referencian frontend/src/lib/api.ts",
    historical: 45,
    compute: () =>
      ownership.entries.find(
        (entry) => entry.productionFile === "frontend/src/lib/api.ts",
      )?.guards.length ?? 0,
    resolution: "REPRODUCED",
    guard: BAND,
    motive:
      "Dato central de §23: renombrar un símbolo aquí rompe 45 archivos. Debe poder bajar.",
  },
  {
    row: "A0-23-OWNERSHIP",
    section: "§23",
    metric: "archivos de producción con ownership difuso (>= 11 guards)",
    historical: 50,
    baseline: 56,
    compute: () => ownership.diffusedFiles.length,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "El censo versionado cuenta la referencia literal al path desde cualquier spec, criterio escrito y uniforme; el scratchpad usaba un emparejamiento más estrecho no recuperable. La conclusión de §23 se refuerza, no se debilita.",
  },
  {
    row: "A0-23-OWNERSHIP",
    section: "§23",
    metric: "nombres de test duplicados entre archivos",
    historical: 11,
    compute: () => ownership.duplicateTestNames.length,
    resolution: "REPRODUCED",
    guard: BAND,
    motive: "Duplicación textual despreciable (§23); no es un invariante.",
  },
  {
    row: "A0-23-OWNERSHIP",
    section: "§23",
    metric: "archivos de producción referenciados por algún spec",
    historical: 411,
    baseline: 483,
    compute: () => ownership.totals.referencedProductionFiles,
    resolution: "RECLASSIFIED",
    guard: BAND,
    motive:
      "Misma causa que el ownership difuso: el criterio de referencia está declarado (cita literal del path desde cualquier spec) y es uniforme, mientras el del scratchpad no es recuperable. La conclusión de §23 se refuerza. Re-anclaje 385 -> 483: el árbol referenciaba 482 archivos, en el tope de la banda 385 +- 97 (482). PR-SEC-19j-2 suma AdminAccountDisableControl.tsx, citado por su test de contrato: crecimiento intencional, re-anclado al valor medido sin ampliar GROWTH_TOLERANCE.",
  },
];

/**
 * Cifras de A.0 que NO se reproducen desde el árbol porque dependen de
 * ejecutar la suite, el coverage o GitHub. No se simulan aquí: se declara el
 * comando del repositorio que las produce (`AGENTS.md` §6: no inventar
 * equivalentes, no inferir PASSED).
 */
const EXECUTION_DERIVED_METRICS: readonly {
  readonly row: string;
  readonly section: string;
  readonly metric: string;
  readonly command: string;
  readonly reason: string;
}[] = [
  {
    row: "A0-EXEC-RUNNER",
    section: "§3, §6.1",
    metric: "4.590 entradas del runner, 4.580 pass, 1 skipped",
    command: "pnpm test",
    reason:
      "Incluye subtests anidados y entradas de nivel archivo que sólo existen durante la ejecución.",
  },
  {
    row: "A0-EXEC-FAILED",
    section: "§3, §10.2",
    metric: "9 FAILED = 8 launcher win32 + 1 DB",
    command: "pnpm test",
    reason:
      "Depende de plataforma (grupo A) y de la precondición de DB (grupo B); estado PRE-03 de §31.0.",
  },
  {
    row: "A0-EXEC-SECURITY",
    section: "§9.1, §17",
    metric: "134 tests de architecture/security",
    command:
      'node --experimental-strip-types --test "test/architecture/security/*.test.ts"',
    reason:
      "Cifra del runner sobre una corrida concreta: ninguna lectura estática del árbol puede producirla.",
  },
  {
    row: "A0-EXEC-COVERAGE",
    section: "§21.1",
    metric: "tabla de coverage vacía; 226 archivos en la corrida completa",
    command: "pnpm test:coverage",
    reason: "Instrumentación de runtime; no hay señal equivalente en el árbol.",
  },
  {
    row: "A0-EXEC-TIME",
    section: "§24, §3.5",
    metric: "tiempos observados (26.422 ms, 298,7 ms, 146.129 ms, 1.864 ms)",
    command: "pnpm test",
    reason:
      "HISTORICAL_EXECUTION_EVIDENCE: dependen del host y del momento; A.0 prohíbe leerlas como cifra estable.",
  },
  {
    row: "A0-24-PARETO",
    section: "§24",
    metric:
      "Pareto y ranking de entradas caras (50 % en 33, 80 % en 130, 133,6 s agregados)",
    command:
      'node --experimental-strip-types --experimental-specifier-resolution=node --test --test-reporter=tap "test/**/*.test.ts" > run.tap' +
      " · luego analyzeTapOutput(readFileSync('run.tap', 'utf8')) de test/helpers/census/tap-performance.ts",
    reason:
      "Se deriva de la duración por entrada de una corrida concreta, host y momento dependientes (HISTORICAL_EXECUTION_EVIDENCE, §24). Ninguna lectura del árbol puede producir un wall time: por eso queda EXECUTION_DERIVED, no REPRODUCIBLE_FROM_REPO. Lo que sí se versiona es el PROCESADOR (test/helpers/census/tap-performance.ts, criterio de aceptación de 01B, TG-A08): parseTapEntries/paretoAnalysis recomputan duración por entrada, ranking y umbrales 50 %/80 % de cualquier captura TAP real, con prueba positiva y negativa en el contrato de censo (§31.2). Una corrida distinta puede legítimamente devolver 33/130/133,6 s u otro valor sin que eso invalide el procesador: el dato cambia con el host, el procedimiento no.",
  },
  {
    row: "A0-27-PROJECTION",
    section: "§27",
    metric: "proyección de coste al duplicar el tamaño del proyecto",
    command: "derivación aritmética sobre las cifras de §6.3 de este censo",
    reason:
      "No es una medición sino una extrapolación (×2 sobre el ratio vigente). Se reclasifica como DERIVED_FROM_CENSUS: sus entradas —LOC de producción, LOC de test, specs— ya son reproducibles aquí, y el crecimiento observado 517→562 / 4.019→4.530 pertenece a una revisión pasada del árbol, irrecuperable desde HEAD.",
  },
  {
    row: "A0-EXEC-CI",
    section: "§3, §29",
    metric: "Backend CI = success en los baselines",
    command: "gh run list --branch main",
    reason: "Estado remoto de GitHub, dependiente del momento.",
  },
];

/** Filas de A.0 clasificadas `AUDIT_DERIVED_NOT_YET_REPRODUCIBLE`. */
const AUDIT_DERIVED_ROWS: readonly string[] = [
  "A0-06-FOLDERS",
  "A0-06-RATIOS",
  "A0-06-SUPPORT",
  "A0-07-BUCKETS",
  "A0-07-ORACLE",
  "A0-08-SUBSTRING",
  "A0-09-PATHS",
  "A0-11-MUTATION",
  "A0-12-DOUBLES",
  "A0-13-ENV",
  "A0-13-READERS",
  "A0-14-LAYERS",
  "A0-15-INTEGRATION",
  "A0-16-GUARDS",
  "A0-19-UI",
  "A0-20-REGISTRIES",
  "A0-22-STATUS",
  "A0-23-OWNERSHIP",
  "A0-24-PARETO",
  "A0-27-PROJECTION",
];

/** Filas `REPRODUCIBLE_*` de A.0 que este censo recomputa desde el árbol. */
const REPRODUCIBLE_ROWS: readonly string[] = [
  "A0-06-VOLUME",
  "A0-06-ABSENCES",
  "A0-07-RAW",
  "A0-20-FROZEN",
];

const LEDGER_REPORT: readonly LedgerReport[] = CENSUS_LEDGER.map(evaluateEntry);

test("censo 01B: el tooling versionado calcula cada cifra desde el árbol", () => {
  assert.ok(
    CENSUS_LEDGER.length > 0,
    "el libro mayor del censo no puede estar vacío",
  );

  for (const measured of LEDGER_REPORT) {
    assert.equal(
      Number.isInteger(measured.current),
      true,
      `${measured.metric}: la cifra vigente debe ser un entero calculado`,
    );
    assert.ok(
      measured.current >= 0,
      `${measured.metric}: una cifra de censo no puede ser negativa`,
    );
  }
});

test("censo 01B: cada guard se cumple según su clase declarada", () => {
  const violations = CENSUS_LEDGER.map((entry, index) =>
    guardViolation(entry, LEDGER_REPORT[index]!),
  ).filter((violation): violation is string => violation !== null);

  assert.deepEqual(violations, []);
});

test("censo 01B: toda cifra reclasificada declara diferencia y razón verificable", () => {
  const violations = CENSUS_LEDGER.map(declarationViolation).filter(
    (violation): violation is string => violation !== null,
  );

  assert.deepEqual(violations, []);
  assert.deepEqual(ledgerViolations(CENSUS_LEDGER), []);

  for (const measured of LEDGER_REPORT) {
    if (measured.resolution !== "RECLASSIFIED") {
      continue;
    }

    assert.notEqual(
      measured.declaredDifference,
      0,
      `${measured.metric}: histórico ${measured.historical}, vigente reproducido ${measured.anchor}`,
    );
  }
});

test("censo 01B: ninguna cifra congelada lo está sin poder de revisión", () => {
  const frozen = CENSUS_LEDGER.filter(
    (entry) => entry.guard.kind === "FROZEN_EXACT",
  );

  assert.ok(frozen.length > 0, "el censo declara al menos un invariante");

  for (const entry of frozen) {
    assert.equal(
      entry.historical,
      0,
      `${entry.metric}: sólo se congelan invariantes en 0 (§31.2, fila Congelable)`,
    );
    assert.equal(
      entry.resolution,
      "REPRODUCED",
      `${entry.metric}: un invariante congelado no puede estar reclasificado`,
    );
  }

  for (const entry of CENSUS_LEDGER) {
    if (entry.guard.kind !== "TOLERANCE_BAND") {
      continue;
    }

    assert.ok(
      entry.guard.tolerance > 0 && entry.guard.tolerance <= 0.5,
      `${entry.metric}: la banda debe ser una tolerancia real, no un pase libre`,
    );
  }
});

test("censo 01B: no queda ninguna métrica de A.0/A.4 sin resolución", () => {
  const ledgerRows = new Set(CENSUS_LEDGER.map((entry) => entry.row));
  const executionRows = new Set(
    EXECUTION_DERIVED_METRICS.map((entry) => entry.row),
  );
  const pending = [...AUDIT_DERIVED_ROWS, ...REPRODUCIBLE_ROWS].filter(
    (row) => !ledgerRows.has(row) && !executionRows.has(row),
  );

  assert.deepEqual(
    pending,
    [],
    "cada fila de A.0 queda reproducida, reclasificada o declarada como derivada de ejecución",
  );

  for (const row of ledgerRows) {
    assert.ok(
      AUDIT_DERIVED_ROWS.includes(row) || REPRODUCIBLE_ROWS.includes(row),
      `${row}: el libro mayor no puede contener filas ajenas a A.0`,
    );
  }

  for (const entry of EXECUTION_DERIVED_METRICS) {
    assert.ok(
      entry.command.trim().length > 0 && entry.reason.trim().length >= 40,
      `${entry.metric}: una métrica de ejecución declara su comando y su razón`,
    );
    assert.equal(
      ledgerRows.has(entry.row),
      false,
      `${entry.row}: una métrica no puede resolverse dos veces`,
    );
  }
});

test("censo 01B: las cuatro capacidades de A.4 están versionadas y ejercidas", () => {
  // classify
  assert.equal(classification.specs.length, volumes.specs);
  assert.ok(
    classification.specs.every(
      (spec) => spec.path.startsWith("test/") && spec.path.endsWith(".test.ts"),
    ),
  );

  // coupling
  assert.equal(coupling.totals.files, classification.specs.length);
  assert.deepEqual(
    [...ORACLE_CLASSES].sort(),
    Object.keys(coupling.byClass).sort(),
  );

  // ownership
  assert.ok(ownership.entries.length > 0);
  assert.ok(ownership.supportConsumers.length >= 12);

  // stale-paths
  assert.ok(paths.references.length > 0);
  assert.equal(
    paths.missing.every((reference) => !reference.exists),
    true,
  );
});

test("censo 01B: las clasificaciones particionan la suite sin pérdida", () => {
  const bucketTotal = Object.values(classification.byBucket).reduce(
    (sum, count) => sum + count,
    0,
  );
  const oracleFiles = Object.values(coupling.byClass).reduce(
    (sum, entry) => sum + entry.files,
    0,
  );
  const oracleTests = Object.values(coupling.byClass).reduce(
    (sum, entry) => sum + entry.tests,
    0,
  );
  const folderFileTotal = classification.byFolder.reduce(
    (sum, folder) => sum + folder.files,
    0,
  );

  assert.equal(bucketTotal, classification.specs.length);
  assert.equal(oracleFiles, classification.specs.length);
  assert.equal(oracleTests, classification.totals.tests);
  assert.equal(folderFileTotal, classification.specs.length);
  assert.equal(
    volumes.testFiles,
    volumes.specs + volumes.supportFiles,
    "el inventario de test/** se parte en specs y soporte sin resto",
  );
  assert.equal(
    ownership.distribution.reduce((sum, bucket) => sum + bucket.files, 0),
    ownership.totals.referencedProductionFiles,
    "la distribución de ownership cubre todos los archivos referenciados",
  );
});

test("censo 01B: A0-24-PARETO tiene una ruta de recomputación real, no sólo declarada", () => {
  // El finding de Codex sobre este contrato exigía más que texto conceptual
  // ("... + procesamiento de la salida"): la recomputación tiene que ser un
  // comando ejecutable de verdad. Esta prueba lo ejecuta: corre una porción
  // pequeña y estable de la suite con `--test-reporter=tap` y pasa la salida
  // real al procesador versionado. No se congelan cifras de tiempo (§24,
  // §31.2): sólo se verifica que la ruta completa — correr con TAP, parsear,
  // rankear, calcular Pareto — funciona sobre una corrida de verdad.
  let tap: string;
  // `NODE_TEST_CONTEXT` marks THIS process as a node:test child; inheriting
  // it would make the spawned run detect a (harmless) nested invocation and
  // skip actually running, producing empty TAP output.
  const childEnv = { ...process.env };

  delete childEnv.NODE_TEST_CONTEXT;

  try {
    tap = execFileSync(
      process.execPath,
      [
        "--experimental-strip-types",
        "--experimental-specifier-resolution=node",
        "--test",
        "--test-reporter=tap",
        "test/unit/pricing/*.test.ts",
      ],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: childEnv },
    );
  } catch (error) {
    tap = (error as { stdout?: string }).stdout ?? "";
  }

  assert.ok(tap.length > 0, "la corrida real de TAP no puede estar vacía");

  const result = analyzeTapOutput(tap);

  assert.ok(result.entries.length > 0);
  assert.ok(result.totalDurationMs > 0);
  assert.ok(result.entriesFor50Percent >= 1);
  assert.ok(result.entriesFor50Percent <= result.entries.length);
  assert.ok(result.entriesFor80Percent >= result.entriesFor50Percent);
  assert.ok(result.entriesFor80Percent <= result.entries.length);

  // Ranking realmente ordenado por duración descendente.
  for (let index = 1; index < result.entries.length; index += 1) {
    assert.ok(
      result.entries[index - 1]!.durationMs >= result.entries[index]!.durationMs,
    );
  }
});

test("censo 01B: los hallazgos cualitativos del rector siguen vigentes", () => {
  // §7.3: el acoplamiento candidato se concentra en una sola carpeta.
  const [densest] = coupling.candidateConcentration;

  assert.ok(densest !== undefined, "el pool de candidatos no puede estar vacío");
  assert.equal(densest.folder, "test/unit/ui");

  // §22: el error-path domina sobre el happy path en la frontera HTTP.
  const happyPath = statusAssertions("200") + statusAssertions("201");
  const errorPath = ["400", "401", "403", "404", "409", "426", "429", "500"]
    .map(statusAssertions)
    .reduce((sum, count) => sum + count, 0);

  assert.ok(
    errorPath > happyPath,
    "§22: la suite debe seguir asertando más error-path que happy path",
  );

  // §23: el ownership difuso sigue siendo el freno real al refactor.
  assert.ok(
    ownership.diffusedFiles.length >= 40,
    `§23: ownership difuso (>= ${DIFFUSED_OWNERSHIP_THRESHOLD} guards) por debajo de lo auditado`,
  );

  // §8.2: el umbral de dominancia de substring está declarado y es efectivo.
  assert.equal(SUBSTRING_DOMINANCE, 0.8);
  assert.ok(coupling.substringDominatedPool.files.length > 0);
});

test("censo 05A: la deuda de lectores ad hoc rompe al crecer y la adopción del lector canónico al caer", () => {
  const readerDebt = CENSUS_LEDGER.filter(
    (entry) => entry.row === "A0-13-READERS",
  );

  assert.ok(
    readerDebt.length >= 6,
    "A0-13-READERS conserva sus seis cifras de deuda de lectores",
  );

  for (const entry of readerDebt) {
    assert.equal(
      entry.guard.kind,
      "NON_INCREASING",
      `${entry.metric}: la deuda de lectores es de no-regresión, no una banda`,
    );

    const { anchor } = evaluateEntry(entry);
    const worse = { ...entry, compute: () => anchor + 1 };
    const better = { ...entry, compute: () => Math.max(anchor - 1, 0) };
    const migrated = { ...entry, compute: () => 0 };

    assert.match(
      guardViolation(worse, evaluateEntry(worse)) ?? "",
      /supera la cota de no-regresión/,
      `${entry.metric}: un lector ad hoc más debe poner el censo en rojo`,
    );
    assert.equal(
      guardViolation(better, evaluateEntry(better)),
      null,
      `${entry.metric}: migrar un lector al canónico no puede poner el censo en rojo`,
    );
    assert.equal(
      guardViolation(migrated, evaluateEntry(migrated)),
      null,
      `${entry.metric}: la migración completa no puede poner el censo en rojo`,
    );
  }

  // Checkpoint PRE del cierre consolidado 05A (main@4e5491ec, POST lote 3): cada
  // fila re-anclada vale hoy exactamente su baseline POST y volver a la cifra PRE
  // la pone en rojo, de modo que revertir cualquier migración ya completada rompe.
  const preConsolidatedClosure = new Map<string, number>([
    ["specs con lector propio", 275],
    ["specs que definen su propio walker de árbol", 17],
    ["specs que normalizan CRLF a mano", 280],
    ["specs que leen filesystem sin normalizar CRLF", 130],
    ["specs que definen su propio lector readSource", 59],
  ]);

  assert.deepEqual(
    readerDebt
      .filter((entry) => entry.baseline !== undefined)
      .map((entry) => entry.metric)
      .sort(),
    [...preConsolidatedClosure.keys()].sort(),
    "toda fila de deuda re-anclada declara su checkpoint PRE del cierre consolidado 05A",
  );

  for (const entry of readerDebt.filter((candidate) => candidate.baseline !== undefined)) {
    const { anchor, current } = evaluateEntry(entry);
    const pre = preConsolidatedClosure.get(entry.metric) as number;
    const reverted = { ...entry, compute: () => pre };

    assert.equal(current, anchor, `${entry.metric}: el baseline es el valor POST exacto`);
    assert.ok(pre > anchor, `${entry.metric}: el cierre consolidado reduce la deuda`);
    assert.match(
      guardViolation(reverted, evaluateEntry(reverted)) ?? "",
      new RegExp(`: ${pre} supera la cota de no-regresión ${anchor}$`),
      `${entry.metric}: volver al checkpoint PRE debe poner el censo en rojo`,
    );
  }

  // Espejo: la adopción del lector canónico es un piso sin techo, no una banda.
  const adoption = CENSUS_LEDGER.filter(
    (entry) =>
      entry.row === "A0-06-SUPPORT" &&
      entry.metric === "importadores de helpers/tracked-source-files.ts",
  );

  assert.deepEqual(
    adoption.map((candidate) => candidate.section),
    ["§6.4"],
    "la métrica de adopción aparece una sola vez",
  );

  const [adoptionEntry] = adoption as [CensusEntry];
  const { anchor, current } = evaluateEntry(adoptionEntry);

  assert.equal(adoptionEntry.guard.kind, "NON_DECREASING");
  assert.equal(adoptionEntry.resolution, "RECLASSIFIED");
  assert.equal(adoptionEntry.historical, 8, "el histórico de §6.4 se conserva");
  assert.equal(adoptionEntry.baseline, 411, "piso versionado tras el consumidor de C06");
  assert.equal(anchor, 411, "el piso incorpora los consumidores canónicos de TEST-GLOBAL-09 y C06, no el histórico");
  // +1: DRV V1 dashboard-drv-v1-drive-fidelity lee la referencia Drive por el lector canónico.
  // +2: DRV V7 dashboard-drv-v7-menus-tooltips y dashboard-drv-v7-overlay-fidelity leen fuentes por el lector canónico.
  // +1: clinic-reports-study-type-label lee el owner de la columna ESTUDIO por el lector canónico.
  // +1: drizzle-config-db-url lee drizzle.config.ts y backend-ci.yml por el lector canónico.
  // +1: global-search-state-retention lee la migración 0031, el repositorio y el preflight por el lector canónico.
  // +1: security-client-ip-proxy-signing lee proxy.ts y next.config.ts por el lector canónico (PR-SEC-10).
  // +1: security-ip-independent-ceilings lee las rutas de login, contacto y públicas por el lector canónico (PR-SEC-10).
  // +1: storage-orphan-inventory-structure lee las fuentes del inventario de Storage por el lector canónico (SEC-09D).
  // +1: admin-mfa-schema-migration lee la migración 0033, el journal y el schema por el lector canónico (PR-SEC-19b).
  // +1: admin-mfa-management-dialog lee el diálogo de seguridad y el módulo de usuarios y roles por el lector canónico (PR-SEC-19e-2).
  // +1: account-disable-schema-migration lee la migración 0034, el journal y el schema por el lector canónico (PR-SEC-19h).
  // +1: account-disable-enforcement lee server/db.ts por el lector canónico (PR-SEC-19i-1).
  // +1: admin-account-disable-ui lee el control, la tarjeta, el diálogo y el drawer por el lector canónico (PR-SEC-19j-2).
  // -1: frontend-public-visual-primitives se retira junto con PublicAction, PublicHero y RenderPrimitives, que ninguna página importaba.
  // +1: public-clinic-guide-migration lee la migración 0035 y el journal por el lector canónico.
  // +1: report-seals-push-migration lee la migración 0036 y el journal por el lector canónico.
  // +1: frontend-service-worker-push lee el service worker por el lector canónico.
  assert.equal(current, 451, "la migración 0036 y los avisos suman dos a los 449 importadores del lector canónico");
  assert.equal(
    guardViolation(adoptionEntry, evaluateEntry(adoptionEntry)),
    null,
    `vigente ${current}: la adopción real no puede poner el censo en rojo`,
  );
  const belowFloor = { ...adoptionEntry, compute: () => 410 };
  assert.match(guardViolation(belowFloor, evaluateEntry(belowFloor)) ?? "", /por debajo del piso/, "perder un consumidor del piso causal sigue fallando");

  for (const grown of [411, 412, 1000]) {
    const at = { ...adoptionEntry, compute: () => grown };

    assert.equal(
      guardViolation(at, evaluateEntry(at)),
      null,
      `${grown} importadores: adoptar el lector canónico no puede poner el censo en rojo`,
    );
  }

  // 410 = piso previo a C06 (POST - 1); 14 = checkpoint PRE (POST lote 3); 8 = histórico de §6.4.
  for (const regressedTo of [410, 14, 8]) {
    const regressed = { ...adoptionEntry, compute: () => regressedTo };

    assert.match(
      guardViolation(regressed, evaluateEntry(regressed)) ?? "",
      new RegExp(`: ${regressedTo} cae por debajo del piso de no-decrecimiento 411$`),
      `${regressedTo} importadores: revertir una migración completada debe poner el censo en rojo`,
    );
  }
});
