import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";

// ─────────────────────────────────────────────────────────────────────────────
// Successor of `frontend-dashboard-horizontal-nav.test.ts`, retired with its
// subject in B08.
//
// What died with `DashboardHorizontalNav` is the component-shaped half of that
// contract: its private `ADMIN_NAV_ITEMS`/`CLINIC_NAV_ITEMS` literals, its
// inline `${ROUTES.x}?module=y` template strings and its own surface
// resolution. Those are not weaker here — they no longer exist anywhere,
// because B08 moved module navigation onto the B07 primitives, which derive
// ids, order and labels from the catalog and build every href through
// `buildDashboardModuleHref`.
//
// What SURVIVES that component is the real invariant it was protecting: every
// module of both roles stays reachable from the canonical navigation table, by
// its canonical label. That is asserted here against the owner
// (`dashboardModules.ts`), which is a strictly stronger anchor than a substring
// of one component: a module cannot be dropped from navigation by editing a
// component any more.
//
// The topbar and shell-router composition assertions are kept, updated for the
// post-B08 header: the bar is now the header's ONLY band, because the lateral
// navigation is mounted beside `main`, not underneath the bar.
// ─────────────────────────────────────────────────────────────────────────────

const MODULE_CATALOG_PATH =
  "frontend/src/features/dashboard/config/dashboardModules.ts";
const MODULE_ICONS_PATH =
  "frontend/src/components/dashboard/dashboardModuleIcons.ts";
const DRAWER_PATH = "frontend/src/components/dashboard/NavigationDrawer.tsx";
const RAIL_PATH = "frontend/src/components/dashboard/NavigationRail.tsx";
const FRAME_PATH =
  "frontend/src/components/dashboard/DashboardNavigationFrame.tsx";
const TOPBAR_PATH = "frontend/src/components/dashboard/DashboardTopbar.tsx";
const SHELL_ROUTER_PATH =
  "frontend/src/components/dashboard/DashboardShellRouter.tsx";

test("every admin module stays reachable from the canonical navigation table", () => {
  const catalog = read(MODULE_CATALOG_PATH);
  const icons = read(MODULE_ICONS_PATH);

  // Same ten modules the retired horizontal nav exposed, including the three
  // system/configuration modules PR-GD1 promoted out of the hub.
  const adminModules: ReadonlyArray<{ label: string; moduleId: string }> = [
    { label: "Resumen", moduleId: "admin" },
    { label: "Informes", moduleId: "admin-report-upload" },
    { label: "Estado", moduleId: "admin-health" },
    { label: "Clínicas", moduleId: "admin-clinics" },
    { label: "Tokens", moduleId: "admin-particular-tokens" },
    { label: "Precios", moduleId: "admin-pricing" },
    { label: "Sesiones", moduleId: "admin-sessions" },
    { label: "Usuarios", moduleId: "admin-users-roles" },
    { label: "Auditoría", moduleId: "audit-log" },
    { label: "Mantenimiento", moduleId: "admin-maintenance" },
  ];

  assert.equal(adminModules.length, 10, "the admin role has ten modules");

  for (const { label, moduleId } of adminModules) {
    assert.ok(
      catalog.includes(`{ moduleId: "${moduleId}", label: "${label}"`),
      `admin navigation must expose ${moduleId} as "${label}"`,
    );
    assert.ok(
      icons.includes(`"${moduleId}":`) || icons.includes(`  ${moduleId}:`),
      `admin module ${moduleId} must own a glyph`,
    );
  }
});

test("every clinic module stays reachable from the canonical navigation table", () => {
  const catalog = read(MODULE_CATALOG_PATH);
  const icons = read(MODULE_ICONS_PATH);

  // The five clinic modules PR-CL4 resolved onto `?module=`. B08 adopted the
  // CATALOG's labels and order, not the retired nav's: the operational default
  // is "Operaciones", never a "Resumen" entry that read like a hub the clinic
  // dashboard does not have.
  const clinicModules: ReadonlyArray<{ label: string; moduleId: string }> = [
    { label: "Operaciones", moduleId: "operaciones" },
    { label: "Informes", moduleId: "informes" },
    { label: "Logística", moduleId: "logistica" },
    { label: "Perfil", moduleId: "perfil" },
    { label: "Tokens", moduleId: "tokens" },
  ];

  assert.equal(clinicModules.length, 5, "the clinic role has five modules");

  for (const { label, moduleId } of clinicModules) {
    assert.ok(
      catalog.includes(`{ moduleId: "${moduleId}", label: "${label}"`),
      `clinic navigation must expose ${moduleId} as "${label}"`,
    );
    assert.ok(
      icons.includes(`"${moduleId}":`) || icons.includes(`  ${moduleId}:`),
      `clinic module ${moduleId} must own a glyph`,
    );
  }
});

test("the shared href grammar spells the clinic default module as its canonical bare URL", () => {
  const source = read(
    "frontend/src/features/dashboard/application/dashboardModuleNavigation.ts",
  );
  const builder = source.slice(source.indexOf("export function buildDashboardModuleHref("));

  assert.match(
    builder,
    /if \(basePath === ROUTES\.dashboard\) \{\s+return clinicModuleHref\(basePath, DEFAULT_CLINIC_MODULE, moduleId\);/,
    "a click before the navigation owner mounts must commit /dashboard, not ?module=operaciones",
  );
});

test("the lateral navigation navigates via PublicRouteControl and the shared grammar", () => {
  for (const path of [DRAWER_PATH, RAIL_PATH]) {
    const source = read(path);

    assert.ok(
      source.includes(
        'import { PublicRouteControl } from "@/components/public/PublicRouteControl";',
      ),
      `${path} must navigate through the route control`,
    );
    assert.ok(
      source.includes("buildDashboardModuleHref(basePath, item.moduleId)"),
      `${path} must build every href through the application layer`,
    );
    // Desktop/tablet space pass: the admin hub and its Inicio item are retired.
    assert.equal(
      source.includes("buildAdminHubHref"),
      false,
      `${path} must not link the retired admin hub`,
    );
    assert.ok(
      source.includes('aria-current={isActive ? "page" : undefined}'),
      `${path} must mark only the active module`,
    );
    assert.equal(/from "next\/link"/.test(source), false, `${path}: no next/link`);
    assert.equal(/<a\s/.test(source), false, `${path}: no anchors`);
  }
});

test("the lateral primitives preserve distinct landmarks and complete accessible names", () => {
  const drawer = read(DRAWER_PATH);
  const rail = read(RAIL_PATH);

  for (const [source, compact] of [
    [drawer, false],
    [rail, true],
  ] as const) {
    assert.ok(
      source.includes(
        compact
          ? 'const ADMIN_LANDMARK = "Navegación lateral compacta de administración";'
          : 'const ADMIN_LANDMARK = "Navegación lateral de administración";',
      ),
    );
    assert.ok(
      source.includes(
        compact
          ? 'const CLINIC_LANDMARK = "Navegación lateral compacta de clínica";'
          : 'const CLINIC_LANDMARK = "Navegación lateral de clínica";',
      ),
    );
    assert.ok(
      source.includes("aria-label={isAdmin ? ADMIN_LANDMARK : CLINIC_LANDMARK}"),
      "each visible navigation landmark needs a role- and primitive-specific name",
    );
    assert.ok(
      source.includes('aria-hidden="true"'),
      "module glyphs stay decorative",
    );
  }

  assert.ok(
    drawer.includes(
      '<span className="dashboard-navigation-drawer-label">{item.label}</span>',
    ),
    "the drawer exposes the full visible label as the control name",
  );
  assert.ok(rail.includes("aria-label={item.label}"));
  // V7: the native title is replaced by DashboardTooltip, so the full label is shown once.
  assert.equal(rail.includes("title={"), false);
  assert.ok(rail.includes("<DashboardTooltip key={item.moduleId} label={item.label}>"));
  assert.ok(
    rail.includes(
      '<span className="dashboard-navigation-rail-label">{item.shortLabel}</span>',
    ),
    "the compact rail keeps the short visible label while aria-label carries the full name",
  );
});

test("the lateral primitives keep natural keyboard order without roving tabindex", () => {
  for (const path of [DRAWER_PATH, RAIL_PATH]) {
    const source = read(path);

    assert.equal(
      /tabIndex\s*=/.test(source),
      false,
      `${path} must keep the route controls in natural DOM tab order`,
    );
    assert.equal(
      /onKeyDown\s*=/.test(source),
      false,
      `${path} must not replace the route control's native keyboard activation`,
    );
  }
});

test("both surfaces notify their controller before route navigation", () => {
  // DASHBOARD_GLOBAL_LIVE_SYNC: this used to pin the signal as clinic-only. The
  // admin controller then waited for the URL commit, which lands only after the
  // whole no-store server render, so an admin click painted nothing until then.
  for (const path of [DRAWER_PATH, RAIL_PATH]) {
    const source = read(path);

    assert.ok(
      source.includes(
        'import { requestClinicModuleActivate } from "@/lib/clinic-hub-reset";',
      ),
      `${path} must keep the clinic optimistic activation signal`,
    );
    assert.ok(
      source.includes(
        'import { requestAdminModuleActivate } from "@/lib/admin-hub-reset";',
      ),
      `${path} must publish the admin optimistic activation signal`,
    );
    assert.equal(
      source.includes("if (isAdmin) return;"),
      false,
      `${path}: the signal must not be clinic-only`,
    );
    assert.ok(
      source.includes("? requestAdminModuleActivate(item.moduleId)"),
      `${path} must fire the admin signal before the URL commit lands`,
    );
    assert.ok(
      source.includes(": requestClinicModuleActivate(item.moduleId);"),
      `${path} must fire the clinic signal before the URL commit lands`,
    );
    assert.ok(
      source.includes("if (claimed) event.preventDefault();"),
      `${path} must not push a navigation the controller claimed (single flight)`,
    );
  }
});

// The frame holds exactly one piece of state: the generation that rebuilds the
// band's nodes when hydration left server attributes the props disagree with
// (C23a late reveal). It is the band's key and nothing else; any other state,
// effect, reducer, ref or store is a second source of the current item.
const GENERATION_STATE = "const [generation, setGeneration] = useState(0);";
const GENERATION_KEY = "<Fragment key={generation}>";
const GENERATION_REBUILD = "if (staleBand(surface, activeModule)) setGeneration((value) => value + 1);";

function bandStateViolations(frame: string): string[] {
  const count = (pattern: RegExp) => frame.match(pattern)?.length ?? 0;
  const violations: string[] = [];
  if (/\buse(Effect|Reducer|Ref|SyncExternalStore)\b/.test(frame)) {
    violations.push("passive effect, reducer, ref or store");
  }
  if (count(/\buseState\b/g) !== 2 || !frame.includes(GENERATION_STATE)) {
    violations.push("state other than the rebuild generation");
  }
  if (count(/\bgeneration\b/g) !== 2 || !frame.includes(GENERATION_KEY)) {
    violations.push("generation read for anything but the band's key");
  }
  if (count(/\bsetGeneration\b/g) !== 2 || !frame.includes(GENERATION_REBUILD)) {
    violations.push("generation moved by anything but a stale hydrated band");
  }
  if (count(/\buseLayoutEffect\b/g) !== 2) violations.push("more than the one rebuild check");
  return violations;
}

test("the band rebuild generation is the frame's only state, and a second source of truth fails", () => {
  const frame = read(FRAME_PATH);
  const mutations: ReadonlyArray<[string, string]> = [
    ["private intent", frame.replace(GENERATION_STATE, `${GENERATION_STATE}\n  const [pending, setPending] = useState(activeModule);`)],
    ["state seeded from the module", frame.replace("useState(0);", "useState(activeModule === null ? 0 : 1);")],
    ["commit-driven reset", frame.replace(GENERATION_REBUILD, `${GENERATION_REBUILD}\n    useEffect(() => setGeneration(0), [activeModule]);`)],
    ["reducer", frame.replace(GENERATION_STATE, `${GENERATION_STATE}\n  useReducer((value: number) => value + 1, 0);`)],
    ["generation as the current item", frame.replace("<NavigationRail {...props} />", "<NavigationRail {...props} activeModule={generation ? null : activeModule} />")],
    ["unconditional rebuild", frame.replace(GENERATION_REBUILD, "setGeneration((value) => value + 1);")],
  ];

  for (const [label, mutated] of mutations) {
    assert.notEqual(mutated, frame, `${label}: the mutation applies`);
    assert.notDeepEqual(bandStateViolations(mutated), [], `${label} must fail the frame contract`);
  }
});

test("the band renders the stage owner's module, never its own reading of the commit", () => {
  // DASHBOARD_STAGE_MODULE: the band used to keep a private copy of the pending
  // activation and drop it on every URL commit. A `?module=` navigate action
  // completes before the server answers, so a superseded push can commit ahead
  // of the latest one; the stage owner classified it and kept the new module,
  // the band followed it back to the module the user had left.
  const frame = read("frontend/src/components/dashboard/DashboardNavigationFrame.tsx");

  for (const hook of ["useAdminStageModule()", "useClinicStageModule()"]) {
    assert.ok(frame.includes(hook), `the band renders what the stage owner publishes (${hook})`);
  }
  for (const bus of ["@/lib/admin-hub-reset", "@/lib/clinic-hub-reset"]) {
    assert.equal(
      frame.includes(bus),
      false,
      "the band is chrome: it neither listens to nor mirrors the activation bus, the owner does",
    );
  }
  assert.deepEqual(
    bandStateViolations(frame),
    [],
    "no private intent and no commit-driven reset: the current item is the owner's, not the band's",
  );
  assert.equal(
    /<LateralNavigation surface="clinic" activeModule=\{routeModule\} \/>/.test(frame),
    false,
    "a full route's band follows the activation instead of staying pinned to its module",
  );
  assert.equal(
    /router\.refresh|location\.reload|setTimeout/.test(frame),
    false,
    "the live item must not be produced by a refresh or a timer",
  );
});

test("every stage owner publishes the module it shows; every chrome surface renders it", () => {
  // PR-NAV-03: on the admin surface the owner is the navigation machine. Stage
  // and chrome render the same `display`, through one hook each, so there is
  // nothing to publish and no second copy that could disagree.
  const adminStage = read("frontend/src/app/dashboard/admin/AdminDashboardWorkspaceController.tsx");
  assert.ok(
    adminStage.includes("const navigation = useAdminDashboardNavigation();") &&
      adminStage.includes("const activeModule = navigation === null ? urlModule : navigation.module;"),
    "the admin stage shows the machine's display",
  );
  assert.equal(adminStage.includes("usePublishStageModule"), false, "the admin stage is not a second owner");
  assert.ok(
    read("frontend/src/components/dashboard/useStageModule.ts").includes(
      'if (surface === "admin") return adminNavigation === null ? undefined : adminNavigation.module;',
    ),
    "the admin chrome reads the same display, and the URL when no owner is mounted",
  );
  const adminOwner = read("frontend/src/components/dashboard/DashboardNavigationProvider.tsx");
  assert.ok(
    adminOwner.includes("display: previewDisplay(MACHINE, surface.config, snapshot, source.location),") &&
      adminOwner.includes("const view = useNavigationView(ADMIN_SURFACE);") &&
      adminOwner.includes("const searchParams = useSearchParams();"),
    "the display is derived in render, in the same commit as the URL",
  );
  // Surface isolation (PR-NAV-04): the layout and the provider are shared, the
  // store is not. The provider resolves the surface of the route from the
  // pathname alone and holds one store slot for it, replaced when the surface
  // changes; outside the dashboard surfaces it hands out none and mounts no
  // owner. It never reads the search params itself.
  const provider = adminOwner.slice(
    adminOwner.indexOf("export function DashboardNavigationProvider("),
    adminOwner.indexOf("const subscribeToNothing"),
  );
  assert.ok(
    provider.includes("const surface = surfaceOf(usePathname());") &&
      provider.includes(
        "const slot = surface === null ? null : held?.surface === surface ? held : createStoreSlot(surface);",
      ) &&
      provider.includes("<StoreSlotContext.Provider value={slot}>") &&
      provider.includes("{slot === null ? null : ("),
    "one owner and one store slot per dashboard surface, none elsewhere",
  );
  for (const urlRead of ["useSearchParams", "useRouter", "createStore("]) {
    assert.equal(provider.includes(urlRead), false, `the layout-level provider does not touch ${urlRead}`);
  }
  // The page is never inside a boundary of the owner: a boundary around the
  // children would make the server send the page twice, fallback and content.
  assert.ok(
    provider.includes(
      "<Suspense fallback={null}>\n          <NavigationOwner onDisplayChange={countDisplayChange} />\n        </Suspense>",
    ) &&
      provider.includes(
        "      )}\n      <DisplayChangesContext.Provider value={displayChanges}>{children}</DisplayChangesContext.Provider>\n    </StoreSlotContext.Provider>",
      ),
    "the owner is a sibling of the children and renders nothing",
  );
  // A boundary that is still server HTML never hears the store, and React does
  // not hydrate it while a navigation is pending: a changed context does it.
  assert.ok(
    adminOwner.includes("if (announced.current === displayKey) return;") &&
      adminOwner.includes("const announced = useRef(displayKey);") &&
      !adminOwner.includes("useContext(DisplayChangesContext)"),
    "a change of the display, never the first one, reaches the boundaries not hydrated yet",
  );
  assert.equal(adminOwner.split("<Suspense").length - 1, 1, "the only boundary of the owner wraps the owner itself");
  assert.ok(
    adminOwner.includes("store ??= createStore(surface, router, located);") &&
      adminOwner.split("createStore(surface, router, located)").length - 1 === 1,
    "one store per visit, created in render by whoever reads the URL first (A1)",
  );
  const consumers = adminOwner.slice(adminOwner.indexOf("function useNavigationSource("));
  assert.ok(
    consumers.includes("const owned = slot !== null && (only === undefined || slot.surface === only) ? slot : null;") &&
      consumers.includes("if (owned === null || urlKey === null) return null;") &&
      consumers.includes("store: owned.resolve(router, seen)"),
    "without a slot of its own surface there is no store to reach",
  );
  // Each surface is declared apart and shares nothing with the other: neither
  // its modules, nor its storage key, nor its adapter, nor its URL grammar.
  const adminSurface = adminOwner.slice(adminOwner.indexOf("const ADMIN_CONFIG"), adminOwner.indexOf("const CLINIC_CONFIG"));
  const clinicSurface = adminOwner.slice(adminOwner.indexOf("const CLINIC_CONFIG"), adminOwner.indexOf("const SURFACES"));
  assert.ok(adminSurface.length > 0 && clinicSurface.length > 0);
  for (const clinicOnly of [
    "CLINIC_LAST_MODULE_STORAGE_KEY",
    "CLINIC_MODULE_IDS",
    "parseClinicModule",
    "registerClinicNavigationOwner",
    "clinicModuleHref",
  ]) {
    assert.equal(adminSurface.includes(clinicOnly), false, `the admin surface touches no clinic mechanism: ${clinicOnly}`);
  }
  for (const adminOnly of [
    "ADMIN_LAST_MODULE_STORAGE_KEY",
    "ADMIN_MODULE_IDS",
    "parseAdminModule",
    "registerAdminNavigationOwner",
    "adminHref",
  ]) {
    assert.equal(clinicSurface.includes(adminOnly), false, `the clinic surface touches no admin mechanism: ${adminOnly}`);
  }
  assert.ok(
    adminOwner.includes("useNavigationView(ADMIN_SURFACE)") && adminOwner.includes("useNavigationView(CLINIC_SURFACE)"),
    "each surface's consumers reach their own owner only",
  );
  assert.equal(adminOwner.includes("stageModule"), false, "the owner publishes nothing to the chrome store");

  const owners = [
    [
      "frontend/src/components/dashboard/ClinicDashboardWorkspaceController.tsx",
      'usePublishStageModule("clinic", isHubActive ? null : activeModule);',
    ],
    [
      "frontend/src/components/dashboard/ClinicFullRouteModuleStage.tsx",
      'usePublishStageModule("clinic", leavingTo, leavingTo !== null);',
    ],
  ] as const;
  for (const [path, publish] of owners) {
    assert.ok(read(path).includes(publish), `${path} publishes its resolved module`);
  }

  for (const path of [
    "frontend/src/components/dashboard/DashboardMobileNav.tsx",
    "frontend/src/components/dashboard/ModuleContextTitle.tsx",
  ]) {
    const source = read(path);
    assert.ok(source.includes("useStageModule(surface)"), `${path} renders the owner's module`);
    assert.equal(
      /observe(Admin|Clinic)ModuleActivate/.test(source),
      false,
      `${path} keeps no mirror of the activation bus`,
    );
  }
});

test("topbar is a single-band header: module navigation moved beside main", () => {
  const source = read(TOPBAR_PATH);

  assert.ok(source.includes("<WorkspaceAppBar"));
  assert.equal(
    [...source.matchAll(/<WorkspaceAppBar/g)].length,
    1,
    "the header composes exactly one band",
  );
  assert.equal(
    source.includes("DashboardHorizontalNav"),
    false,
    "B08 retired the second band; the lateral model costs width, not height",
  );
  assert.ok(source.includes("flex shrink-0 flex-col"));
  assert.equal(source.includes("Portal operativo"), false);
  assert.equal(source.includes("Sesión clínica segura"), false);
});

test("the navigation frame places the band beside main, never over it", () => {
  const source = read(FRAME_PATH);

  assert.ok(source.includes('"use client";'));
  assert.ok(source.includes("<NavigationDrawer"));
  assert.ok(source.includes("<NavigationRail"));
  assert.ok(
    source.includes('className="dashboard-navigation-frame"'),
    "the row that holds the band and the workspace",
  );
  assert.equal(
    /position:\s*(fixed|absolute)|className="[^"]*\b(fixed|absolute)\b/.test(source),
    false,
    "the band is a real flex item; overlaying it would cover main",
  );
});

test("shell router no longer renders a vertical sidebar as primary navigation", () => {
  const source = read(SHELL_ROUTER_PATH);

  // B09 collapsed the two per-role bottom navs into one owner, mounted here
  // with the surface the shell already resolved. The mount site did not move:
  // the bar is still a flow sibling of the frame, so the shell keeps
  // subtracting its height from `main` instead of letting it cover content.
  assert.ok(source.includes('import { DashboardMobileNav } from "./DashboardMobileNav";'));
  assert.equal(source.includes("AdminMobileBottomNav"), false);
  assert.equal(source.includes("ClinicMobileBottomNav"), false);
  assert.equal(source.includes("AdminDashboardSidebar"), false);
  assert.equal(source.includes("ClinicDashboardSidebar"), false);
  assert.equal(source.includes("<aside"), false);
  assert.ok(source.includes("flex flex-col h-dvh overflow-hidden"));
  assert.ok(source.includes("data-vetneb-app-shell-surface={surface}"));
  assert.ok(source.includes("<DashboardMobileNav surface={surface} />"));
});

// B06: a selection can arrive after the search hydrates but before the owner
// registers. Claim it so the pending restore cannot race the caller's fallback.
test("an early admin selection is delivered once to the first accepting owner", async () => {
  const { requestAdminModuleActivate, requestAdminHubReset, registerAdminNavigationOwner } = await import(
    "../../../../frontend/src/lib/admin-hub-reset.ts"
  );

  assert.equal(requestAdminModuleActivate("admin-clinics"), true);
  assert.equal(requestAdminModuleActivate("admin-health"), true, "the latest early selection wins");
  requestAdminHubReset();

  const heard: string[] = [];
  const unregister = registerAdminNavigationOwner({
    selectModule(moduleId) {
      heard.push(moduleId);
      return true;
    },
    selectHub() {
      heard.push("hub");
    },
  });
  assert.deepEqual(heard, ["admin-health"], "one early selection is delivered at registration");

  assert.equal(requestAdminModuleActivate("audit-log"), true);
  requestAdminHubReset();
  assert.deepEqual(heard, ["admin-health", "audit-log", "hub"]);

  // A newer owner replaces the previous one; the stale unregister is inert.
  const next: string[] = [];
  const unregisterNext = registerAdminNavigationOwner({
    selectModule(moduleId) {
      next.push(moduleId);
      return true;
    },
    selectHub() {},
  });
  unregister();
  assert.equal(requestAdminModuleActivate("admin-pricing"), true);
  assert.deepEqual(next, ["admin-pricing"]);
  assert.deepEqual(heard, ["admin-health", "audit-log", "hub"], "the replaced owner hears nothing");

  unregisterNext();
  assert.equal(requestAdminModuleActivate("admin-sessions"), true, "the next owner will receive this selection");
  assert.deepEqual(next, ["admin-pricing"]);

  const afterRemount: string[] = [];
  const unregisterAfterRemount = registerAdminNavigationOwner({
    selectModule(moduleId) { afterRemount.push(moduleId); return true; },
    selectHub() {},
  });
  assert.deepEqual(afterRemount, ["admin-sessions"]);
  unregisterAfterRemount();

  assert.equal(requestAdminModuleActivate("admin-health"), true);
  const declined: string[] = [];
  const unregisterDeclined = registerAdminNavigationOwner({
    selectModule(moduleId) { declined.push(moduleId); return false; },
    selectHub() {},
  });
  unregisterDeclined();
  const afterDeclined: string[] = [];
  registerAdminNavigationOwner({
    selectModule(moduleId) { afterDeclined.push(moduleId); return true; },
    selectHub() {},
  })();
  assert.deepEqual([declined, afterDeclined], [["admin-health"], []], "a declined early selection is never replayed");

  const adapter = read("frontend/src/lib/admin-hub-reset.ts");
  for (const retired of ["unheardActivation", "LATE_ACTIVATION_MAX_AGE_MS", "performance.now()", "Listeners"]) {
    assert.equal(adapter.includes(retired), false, `the listener bus and its replay are gone: ${retired}`);
  }
});

// PR-NAV-05: the clinic adapter is the admin one. The full-route stage was the
// last listener of its bus; with the stage a view of the machine's display, a
// request reaches the owner or nobody, and nothing is kept for a later replay.
test("a clinic request with no navigation owner is left to the caller and never replayed", async () => {
  const { requestClinicModuleActivate, requestClinicHubReset, registerClinicNavigationOwner } = await import(
    "../../../../frontend/src/lib/clinic-hub-reset.ts"
  );

  assert.equal(requestClinicModuleActivate("tokens"), false, "no owner: the caller navigates");
  requestClinicHubReset();

  const heard: string[] = [];
  const unregister = registerClinicNavigationOwner({
    selectModule(moduleId) {
      heard.push(moduleId);
      return true;
    },
    selectHub() {
      heard.push("hub");
    },
  });
  assert.deepEqual(heard, [], "nothing asked before the owner registered is replayed");

  assert.equal(requestClinicModuleActivate("perfil"), true);
  requestClinicHubReset();
  assert.deepEqual(heard, ["perfil", "hub"]);

  unregister();
  assert.equal(requestClinicModuleActivate("informes"), false, "an unregistered owner hears nothing");
  assert.deepEqual(heard, ["perfil", "hub"]);

  const adapter = read("frontend/src/lib/clinic-hub-reset.ts");
  for (const retired of ["unheardActivation", "LATE_ACTIVATION_MAX_AGE_MS", "performance.now()", "Listeners", "handsOver"]) {
    assert.equal(adapter.includes(retired), false, `the listener bus and its replay are gone: ${retired}`);
  }
});

test("the stage module is the latest owner's claim, undefined without an owner", async () => {
  const { getStageModuleSnapshot, publishStageModule, subscribeStageModule } = await import(
    "../../../../frontend/src/lib/dashboard/navigation/stageModule.ts"
  );

  assert.equal(getStageModuleSnapshot("admin"), undefined, "no owner: the chrome reads the URL");
  const notified: string[] = [];
  const stop = subscribeStageModule("admin", () =>
    notified.push(String(getStageModuleSnapshot("admin"))),
  );

  // A superseded commit never reaches this store: only the owner's resolution does.
  const releaseB = publishStageModule("admin", "admin-particular-tokens");
  const releaseC = publishStageModule("admin", "admin-pricing");
  releaseB();
  assert.equal(getStageModuleSnapshot("admin"), "admin-pricing", "the stage owner's latest value wins");
  assert.equal(getStageModuleSnapshot("clinic"), undefined, "surfaces never share a claim");

  // An owner mounting while the previous one releases never reads as "no owner".
  const releaseNext = publishStageModule("admin", null);
  releaseC();
  assert.equal(getStageModuleSnapshot("admin"), null, "a module-less stage is null, not undefined");
  releaseNext();
  releaseNext();
  assert.equal(getStageModuleSnapshot("admin"), undefined, "a released owner leaves the URL in charge");
  assert.deepEqual(notified, [
    "admin-particular-tokens",
    "admin-pricing",
    "admin-pricing",
    "null",
    "null",
    "undefined",
  ]);

  stop();
  publishStageModule("admin", "audit-log")();
  assert.equal(notified.length, 6, "an unsubscribed listener hears nothing");
});

test("SINGLE FLIGHT: only a stage owner claims a request, and only when it says so", async () => {
  const globals = globalThis as { window?: unknown };
  const hadWindow = "window" in globals;
  const previousWindow = globals.window;
  globals.window = globalThis;
  try {
    const admin = await import("../../../../frontend/src/lib/admin-hub-reset.ts");
    const clinic = await import("../../../../frontend/src/lib/clinic-hub-reset.ts");

    // The admin adapter holds an early selection for the navigation owner.
    assert.equal(admin.requestAdminModuleActivate("admin-clinics"), true);
    assert.equal(clinic.requestClinicModuleActivate("tokens"), false);

    // PR-NAV-03: the admin owner is the navigation machine. The adapter relays
    // its answer and adds no claim of its own; whether a taken selection
    // navigates at once or is claimed by the flight in the router is the
    // machine's row #29 (dashboard-navigation-machine and -coordinator suites).
    let adminTakes = false;
    const stopAdmin = admin.registerAdminNavigationOwner({
      selectModule: () => adminTakes,
      selectHub() {},
    });
    assert.equal(admin.requestAdminModuleActivate("audit-log"), false, "the owner declined: the caller pushes");
    adminTakes = true;
    assert.equal(admin.requestAdminModuleActivate("admin-pricing"), true, "the owner took it: the caller must not");
    stopAdmin();

    // PR-NAV-04 / PR-NAV-05: the clinic owner is the same machine, on
    // `/dashboard` and on its full routes. A full-route stage is a view: it
    // has nothing to subscribe with, so it can neither claim nor decline.
    let clinicTakes = true;
    const stopClinic = clinic.registerClinicNavigationOwner({
      selectModule: () => clinicTakes,
      selectHub() {},
    });
    assert.equal(clinic.requestClinicModuleActivate("perfil"), true, "the owner took it: the caller must not");
    clinicTakes = false;
    assert.equal(clinic.requestClinicModuleActivate("logistica"), false, "the owner declined: the caller pushes");
    stopClinic();
    assert.equal("subscribeClinicModuleActivate" in clinic, false, "no listener can claim beside the owner");
  } finally {
    if (hadWindow) globals.window = previousWindow;
    else delete globals.window;
  }
});

test("SINGLE FLIGHT: every producer honours a claim and both owners claim and reconcile", () => {
  for (const [path, honours] of [
    ["frontend/src/components/dashboard/NavigationDrawer.tsx", "if (claimed) event.preventDefault();"],
    ["frontend/src/components/dashboard/NavigationRail.tsx", "if (claimed) event.preventDefault();"],
    ["frontend/src/components/dashboard/DashboardMobileKebabMenu.tsx", "if (claimed) event.preventDefault();"],
    [
      "frontend/src/app/dashboard/admin/AdminOverviewQuickLinks.tsx",
      "if (requestAdminModuleActivate(link.module)) event.preventDefault();",
    ],
    ["frontend/src/components/dashboard/DashboardMobileNav.tsx", "if (onActivate(destination.moduleId)) event.preventDefault();"],
    ["frontend/src/components/dashboard/DashboardMobileNav.tsx", "if (onNavigate(destination.moduleId)) event.preventDefault();"],
  ] as const) {
    assert.ok(read(path).includes(honours), `${path} must not navigate a claimed request`);
  }

  // PR-NAV-03: on the admin surface the claim and its reconciliation are rows
  // of the navigation machine; the owner only dispatches and interprets.
  const admin = read("frontend/src/components/dashboard/DashboardNavigationProvider.tsx");
  const machine = read("frontend/src/lib/dashboard/navigation/dashboardNavigationMachine.ts");
  assert.ok(
    admin.includes('if (parsed === null || tag === "BOOTING" || tag === "FAILED") return false;') &&
      admin.includes('store.dispatch({ type: "SELECT_MODULE", module: parsed });\n        return true;'),
    "the admin owner takes every selection the machine will not ignore (DT-10)",
  );
  assert.ok(
    machine.includes("// #29: the flight in the router claims the selection; nothing navigates.") &&
      machine.includes("state: { ...state, next: same(target, state.target) ? null : target },") &&
      machine.includes("effects: [PUBLISH_DISPLAY],"),
    "the machine claims a selection made while a user flight is in the router",
  );
  const landed = machine.slice(machine.indexOf("// #30:"), machine.indexOf("// #32:"));
  assert.ok(
    landed.includes("state.next,") && landed.includes('"replace",'),
    "the machine replaces the landed entry with the claimed module",
  );
  assert.ok(
    machine.includes("if (same(target, state.next ?? state.target)) return stay(ctx, state);"),
    "a flight keeps the newest selection: re-selecting it is the only no-op",
  );
  // DT-16 = A: returning to the committed module is a push to the current URL
  // (#25), which discards the flight; the machine has no native history effect
  // to step back with (S9), so no part of the owner calls history.back().
  assert.ok(
    machine.includes("return returnToCommitted(config, ctx, target, cancelBudget(state)); // #25") &&
      machine.includes('{ type: "ROUTER_PUSH", to: target },'),
    "returning to the committed module pushes its own URL instead of leaving [A, A]",
  );
  for (const path of [
    "frontend/src/app/dashboard/admin/AdminDashboardWorkspaceController.tsx",
    "frontend/src/components/dashboard/DashboardNavigationProvider.tsx",
    "frontend/src/lib/dashboard/navigation/dashboardNavigationCoordinator.ts",
  ]) {
    assert.equal(
      /history\.(back|forward|go|pushState|replaceState)\(|router\.refresh\(/.test(read(path)),
      false,
      `${path}: the admin owner navigates through router.push/replace only (S9, DT-2)`,
    );
  }

  // PR-NAV-04: the clinic surface runs the same rows through the same owner.
  // Its controller is a view: it claims nothing, reconciles nothing and steps
  // back onto nothing (DT-16 = A, row #25 above).
  const clinic = read("frontend/src/components/dashboard/ClinicDashboardWorkspaceController.tsx");
  assert.ok(
    clinic.includes("const navigation = useClinicDashboardNavigation();") &&
      admin.includes("registerOwner: registerClinicNavigationOwner,") &&
      admin.includes("const unregisterOwner = surface.registerOwner({"),
    "the clinic owner takes every selection the machine will not ignore, through the shared owner",
  );
  for (const retired of [
    "navigationState",
    "inFlight",
    "reconcileTo",
    "historyBack",
    "recordNavigationIntent",
    "confirmClinicHubEntry",
    "subscribeClinicModuleActivate",
  ]) {
    assert.equal(clinic.includes(retired), false, `the clinic view keeps no claim of its own: ${retired}`);
  }
  assert.equal(
    /history\.(back|forward|go|pushState|replaceState)\(|router\.refresh\(/.test(clinic),
    false,
    "the clinic view navigates nothing (S9, DT-2)",
  );
  // Leaving the hub is optimistic: until the module commits, the url is still
  // `?hub=1`. It is a location of its own and never the default module: the
  // burst that leaves it pushed from no module entry, so returning to the
  // default from there is a real navigation, and the restore never reads it.
  const clinicSurface = admin.slice(admin.indexOf("const CLINIC_CONFIG"), admin.indexOf("const SURFACES"));
  assert.ok(
    clinicSurface.includes("  if (isHubRequested(query)) return HUB;\n  return {\n    kind: \"module\",") &&
      machine.includes("  return a.kind === b.kind;\n"),
    "a session that starts on the hub has no module entry to step back onto: the hub is module-less",
  );
  assert.ok(
    machine.includes('const atDefault = same(event.location, { kind: "module", module: config.defaultModule });'),
    "the last-module restore never fires while the url is still the hub",
  );
});

test("Abrir módulo completo shows its pending state for the whole full-route navigation", () => {
  // PR-NAV-05: the control is a selection of the navigation owner (OPEN_ROUTE,
  // row #8). Its pending state is the machine's display naming this route, so
  // it lasts exactly as long as the flight and ends in STALLED, never in a
  // transition flag that a payload which never answers would keep forever.
  const control = read("frontend/src/components/dashboard/FullModuleRouteControl.tsx");
  assert.ok(control.includes("const isPending = navigation?.route === href;"));
  assert.ok(
    control.includes("if (navigation?.openRoute(href)) event.preventDefault();"),
    "the owner navigates the route; the control only falls back to its href when it declines",
  );
  assert.ok(control.includes("aria-busy={isPending || undefined}"), "the pending state is exposed, not only painted");
  assert.ok(control.includes('"Abriendo módulo…"'), "the pending state is visible");
  assert.ok(control.includes("<PublicRouteControl"), "keeps the route-control pattern and its pre-hydration fallback");
  assert.equal(/router\.refresh|location\.(reload|assign)|setTimeout|useTransition/.test(control), false);

  for (const [path, href] of [
    ["frontend/src/app/dashboard/ClinicLogisticaWorkspaceSummary.tsx", "ROUTES.dashboardLogistica"],
    ["frontend/src/app/dashboard/ClinicInformesWorkspaceSummary.tsx", "ROUTES.dashboardInformes"],
  ] as const) {
    assert.ok(
      read(path).includes(`<FullModuleRouteControl href={${href}}`),
      `${path} opens its full route through the pending-aware control`,
    );
  }
});

// PR-NAV-05: a full-route stage used to keep the latest activation for the
// controller that replaced it, and to drop it when a Back/Forward started
// (`handsOver`, `unheardActivation`, the `window.event` guard). The store now
// outlives the pathname change, so there is nothing to hand over: the claimed
// selection is the machine's `next` (#29, #30) and a traversal is #17 / #28.
test("a full-route stage keeps no activation: the store that outlives the route does", () => {
  const stage = read("frontend/src/components/dashboard/ClinicFullRouteModuleStage.tsx");
  const machine = read("frontend/src/lib/dashboard/navigation/dashboardNavigationMachine.ts");
  const provider = read("frontend/src/components/dashboard/DashboardNavigationProvider.tsx");

  assert.ok(
    stage.includes("const navigation = useClinicDashboardNavigation();") &&
      stage.includes("const leaving = navigation !== null && navigation.route !== pathname;"),
    "the stage shows the display of the owner and decides nothing",
  );
  for (const retired of ["useState", "useEffect", "clinic-hub-reset", "historyTraversal", "popstate", "window"]) {
    assert.equal(stage.includes(retired), false, `the full-route stage keeps no state of its own: ${retired}`);
  }
  // A then B before A commits: B is claimed by A's flight and leaves when A
  // lands, on whichever page A's commit mounts.
  assert.ok(
    machine.includes("// #30: the flight landed and what the user wants is the selection it claimed."),
    "the latest intent survives the owner change as the machine's own row",
  );
  // The clinic store is one per visit to the surface, across the pathname.
  assert.ok(
    provider.includes("const slot = surface === null ? null : held?.surface === surface ? held : createStoreSlot(surface);"),
    "the store is replaced when the surface changes, never when the pathname does",
  );
  // Back/Forward before the commit: the traversal takes the display on the
  // event, with or without the Navigation API.
  assert.ok(
    provider.includes('if (navigate.navigationType === "traverse") started(navigate.destination?.url);') &&
      provider.includes('window.addEventListener("popstate", onPopState);') &&
      machine.includes("// #17") &&
      machine.includes("return settle(config, ctx, destination, cancelBudget(state)); // #28"),
    "a history navigation supersedes the pending destination in the machine",
  );
});

// DT-5 — the budget of a module navigation. The flight object that used to
// hold it (`createNavigationFlight`, `useNavigationFlight`) is retired: the
// budget is armed per `navId` by the one owner and settled by the machine.
test("DT-5: the navigation budget is 10 000 ms", async () => {
  const budget = await import("../../../../frontend/src/lib/dashboard/navigation/navigationFlight.ts");
  assert.deepEqual({ ...budget }, { NAVIGATION_FLIGHT_BUDGET_MS: 10_000 }, "the constant is all that is left of the flight");
});

test("SINGLE FLIGHT budget: both owners claim only within it and settle it on every terminal state", () => {
  // PR-NAV-04: the clinic stage is a view too. Its claim within the budget,
  // the relay of the latest intent when the budget expires, the flight that is
  // never armed for the committed module and the end of the flight on
  // Back/Forward are the rows of the machine asserted below for the one
  // provider both surfaces share (#29, #31, #13, #4 and #17).
  const clinicView = read("frontend/src/components/dashboard/ClinicDashboardWorkspaceController.tsx");
  for (const retired of [
    "useNavigationFlight",
    "flight.",
    "navigateAbandonedIntent",
    "router.",
    "historyTraversalStarted",
    "pendingIntent",
  ]) {
    assert.equal(clinicView.includes(retired), false, `the clinic view owns no flight: ${retired}`);
  }
  assert.equal(/window\.event|setInterval|location\.reload/.test(clinicView), false);

  // PR-NAV-03: the admin owner keeps the same budget, as rows of the machine
  // interpreted by the coordinator (FSM roadmap §12.5.1, DT-5 = 10 000 ms).
  const adminView = read("frontend/src/app/dashboard/admin/AdminDashboardWorkspaceController.tsx");
  const adminOwner = read("frontend/src/components/dashboard/DashboardNavigationProvider.tsx");
  const coordinator = read("frontend/src/lib/dashboard/navigation/dashboardNavigationCoordinator.ts");
  const machine = read("frontend/src/lib/dashboard/navigation/dashboardNavigationMachine.ts");
  for (const retired of ["useNavigationFlight", "flight.", "navigateAbandonedIntent", "router."]) {
    assert.equal(adminView.includes(retired), false, `the admin view owns no flight: ${retired}`);
  }
  assert.ok(
    adminOwner.includes(
      'import { NAVIGATION_FLIGHT_BUDGET_MS } from "@/lib/dashboard/navigation/navigationFlight";',
    ) && adminOwner.includes("timers.set(navId, setTimeout(expire, NAVIGATION_FLIGHT_BUDGET_MS));"),
    "one budget value in the tree: the admin owner arms the same constant the clinic flight uses",
  );
  assert.equal(adminOwner.split("setTimeout(").length - 1, 1, "the admin owner arms a timer for the budget only");
  assert.ok(
    adminOwner.includes("clearTimeout(timers.get(navId));") && coordinator.includes("for (const navId of [...armed]) cancel(navId);"),
    "an owner that unmounts takes its budget with it",
  );
  assert.ok(
    coordinator.includes("if (navId !== flight) cancel(navId);") && coordinator.includes("if (flight !== null) arm(flight);"),
    "the budget is settled on every terminal state: timers follow the state (A6)",
  );
  const expiry = machine.slice(machine.indexOf("function expire("), machine.indexOf("function fail("));
  assert.ok(
    expiry.includes("// #31: one relay, in the history of the flight it relieves.") &&
      expiry.includes("supersede(ctx.superseded, state.target, state.next),"),
    "the admin owner navigates the latest intent of an abandoned flight, once",
  );
  assert.ok(
    expiry.includes('tag: "STALLED",') && expiry.includes("return stay(ctx, state); // #13 and the ignored pairs"),
    "an abandoned flight with nothing to hand over stalls, and a stale budget is inert: no retry loop",
  );
  assert.ok(
    machine.includes("if (same(target, ctx.committed)) return stay(ctx, state); // #4") &&
      machine.includes("// #17") &&
      machine.includes("effects: [...cancelBudget(state), { type: \"ARM_BUDGET\", navId }, PUBLISH_DISPLAY],"),
    "no flight is armed for the committed module, and Back/Forward ends the flight it finds",
  );
  assert.equal(/window\.event|setInterval|location\.reload/.test(adminOwner + coordinator), false);
});
