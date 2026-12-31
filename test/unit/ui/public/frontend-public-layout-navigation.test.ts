import assert from "node:assert/strict";
import test from "node:test";
import { readSourceFile as read } from "../../../helpers/tracked-source-files.ts";

const PUBLIC_LAYOUT_PATH = "frontend/src/components/layout/PublicLayout.tsx";
const NAVBAR_PATH = "frontend/src/components/layout/Navbar.tsx";
const FOOTER_PATH = "frontend/src/components/layout/Footer.tsx";
const SHELL_CSS_PATH = "frontend/src/styles/public/shell.css";

test("public layout wraps pages with navbar main landmark and footer", () => {
  const source = read(PUBLIC_LAYOUT_PATH);

  assert.ok(source.includes('import { Navbar } from "./Navbar";'));
  assert.ok(source.includes('import { Footer } from "./Footer";'));
  assert.ok(source.includes("interface PublicLayoutProps"));
  assert.ok(source.includes("children: React.ReactNode;"));
  assert.ok(source.includes("<Navbar />"));
  assert.ok(
    source.includes(
      'className="public-page-canvas flex-1"',
    ),
  );
  assert.ok(source.includes('id="main-content"'));
  assert.ok(source.includes("{children}"));
  assert.ok(source.includes("<Footer />"));
});

test("navbar uses centralized public routes for primary navigation", () => {
  const source = read(NAVBAR_PATH);

  assert.equal(source.includes('"use client";'), false);
  assert.ok(source.includes('import { PublicRouteControl } from "@/components/public/PublicRouteControl";'));
  assert.ok(source.includes('import { ACCESS_REQUEST_HREF, ROUTES } from "@/lib/routes";'));
  assert.ok(source.includes('const mobileNavLinks = [{ label: "Inicio", href: ROUTES.home }, ...navLinks];'));
  assert.ok(source.includes('{ label: "Servicios", href: ROUTES.servicios }'));
  assert.ok(source.includes('{ label: "Buscar veterinaria", href: ROUTES.profesionales }'));
  assert.ok(source.includes('{ label: "Clínicas", href: ROUTES.clinicas }'));
  assert.ok(source.includes('{ label: "Particulares", href: ROUTES.particulares }'));
  assert.ok(source.includes('{ label: "Contacto", href: ROUTES.contacto }'));
  assert.ok(source.includes('{ label: "Precios", href: ROUTES.precios }'));
  assert.ok(source.includes('aria-label="Navegación principal"'));
});

test("navbar keeps full navigation desktop-only and exposes mobile dropdown", () => {
  const source = read(NAVBAR_PATH);

  const css = read(SHELL_CSS_PATH);

  assert.ok(source.includes('className="public-header-nav hidden xl:flex"'));
  assert.equal(source.includes("p-1 md:flex"), false);
  assert.equal(source.includes("p-1 lg:flex"), false);
  assert.match(
    css,
    /@media \(min-width: 1280px\) \{\s*\.public-header-bar \{\s*display: grid;\s*grid-template-columns: minmax\(0, 1fr\) auto minmax\(auto, 1fr\);/,
  );
  assert.match(css, /\.public-header-tools \{ grid-column: 3; justify-self: end; \}/);
  assert.ok(source.includes("hidden sm:inline-flex xl:hidden 2xl:inline-flex"));
  assert.ok(source.includes('className="public-menu xl:hidden" data-public-menu'));
  assert.ok(source.includes("<NavbarMenuDismiss />"));
  assert.ok(source.includes("<details"));
  assert.ok(source.includes("<summary"));
  assert.ok(source.includes('aria-label="Navegación mobile"'));
  assert.ok(source.includes("{mobileNavLinks.map((link) => ("));
  assert.equal(source.includes('className="public-cta-outline lg:hidden"'), false);
  assert.equal(source.includes("<Link href={ROUTES.profesionales}>Profesionales</Link>"), false);
  assert.ok(source.includes('{ label: "Buscar veterinaria", href: ROUTES.profesionales }'));
});

test("navbar mobile dropdown includes expected public links", () => {
  const source = read(NAVBAR_PATH);

  assert.ok(source.includes('const mobileNavLinks = [{ label: "Inicio", href: ROUTES.home }, ...navLinks];'));
  assert.ok(source.includes('{ label: "Servicios", href: ROUTES.servicios }'));
  assert.ok(source.includes('{ label: "Buscar veterinaria", href: ROUTES.profesionales }'));
  assert.ok(source.includes('{ label: "Clínicas", href: ROUTES.clinicas }'));
  assert.ok(source.includes('{ label: "Particulares", href: ROUTES.particulares }'));
  assert.ok(source.includes('{ label: "Contacto", href: ROUTES.contacto }'));
  assert.ok(source.includes('{ label: "Precios", href: ROUTES.precios }'));
});

test("navbar keeps expected public link order including precios", () => {
  const source = read(NAVBAR_PATH);

  const serviciosIndex = source.indexOf('{ label: "Servicios", href: ROUTES.servicios }');
  const profesionalesIndex = source.indexOf('{ label: "Buscar veterinaria", href: ROUTES.profesionales }');
  const clinicasIndex = source.indexOf('{ label: "Clínicas", href: ROUTES.clinicas }');
  const particularesIndex = source.indexOf('{ label: "Particulares", href: ROUTES.particulares }');
  const contactoIndex = source.indexOf('{ label: "Contacto", href: ROUTES.contacto }');
  const preciosIndex = source.indexOf('{ label: "Precios", href: ROUTES.precios }');

  assert.ok(serviciosIndex < profesionalesIndex);
  assert.ok(profesionalesIndex < clinicasIndex);
  assert.ok(clinicasIndex < particularesIndex);
  assert.ok(particularesIndex < contactoIndex);
  assert.ok(contactoIndex < preciosIndex);
});

test("navbar exposes home login and access CTAs with VETNEB brand", () => {
  const source = read(NAVBAR_PATH);

  assert.ok(source.includes("href={ROUTES.home}"));
  assert.match(source, /<PublicRouteControl\s+href=\{ROUTES\.home\}\s+variant="bare"\s+className=/);
  assert.equal(source.includes("Patología veterinaria"), false);
  assert.match(
    source,
    /link\.href === ROUTES\.clinicas && \(\s*<PublicRouteControl\s+href=\{ROUTES\.home\}\s+variant="bare"/,
  );
  assert.equal((source.match(/href=\{ROUTES\.home\}/g) ?? []).length, 1);
  assert.ok(source.includes('className="public-header-brand"'));
  assert.equal(source.includes("Microscope"), false);
  assert.ok(source.includes("VETNEB"));
  assert.equal(source.includes(">VN<"), false);
  assert.equal(source.includes("Portal VETNEB"), false);
  assert.ok(source.includes("href={ROUTES.login}"));
  assert.ok(source.includes("Iniciar sesión"));
  assert.equal(source.includes("href={ROUTES.contacto}"), false);
  assert.deepEqual(source.match(/href=\{ACCESS_REQUEST_HREF\}/g), [
    "href={ACCESS_REQUEST_HREF}",
    "href={ACCESS_REQUEST_HREF}",
  ]);
  assert.ok(source.includes("Solicitar acceso"));
});

test("footer uses centralized public routes and contentinfo landmark", () => {
  const source = read(FOOTER_PATH);

  assert.equal(source.includes('"use client";'), false);
  assert.ok(source.includes("PublicRouteControl"));
  assert.ok(source.includes('import { ACCESS_REQUEST_HREF, ROUTES } from "@/lib/routes";'));
  assert.ok(source.includes('role="contentinfo"'));
  assert.ok(source.includes('const footerLinks = ['));
  assert.ok(source.includes('{ label: "Servicios", href: ROUTES.servicios }'));
  assert.ok(source.includes('{ label: "Buscar veterinaria", href: ROUTES.profesionales }'));
  assert.ok(source.includes('{ label: "Clínicas", href: ROUTES.clinicas }'));
  assert.ok(source.includes('{ label: "Contacto", href: ROUTES.contacto }'));
  assert.ok(source.includes('{ label: "Precios", href: ROUTES.precios }'));
  assert.ok(source.includes("footerLinks.map((link) =>"));
});

test("footer exposes access links and legal copy without redundant brand block", () => {
  const source = read(FOOTER_PATH);

  assert.ok(source.includes('{ label: "Iniciar sesión", href: ROUTES.login }'));
  assert.ok(source.includes('{ label: "Acceso particulares", href: ROUTES.particulares }'));
  assert.ok(source.includes('{ label: "Solicitar acceso", href: ACCESS_REQUEST_HREF }'));
  assert.ok(source.includes("Todos los derechos reservados"));
  assert.equal(source.includes("Laboratorio veterinario digital — Argentina"), false);
  assert.equal(source.includes("Laboratorio veterinario digital. Informes, estudios y gestión"), false);
  assert.equal(source.includes("rounded-md bg-primary px-3"), false);
});

test("public navbar and footer stay free of private routes and prohibited demo copy", () => {
  const source = `${read(NAVBAR_PATH)}\n${read(FOOTER_PATH)}`;
  const prohibited = [
    "MUESTRA",
    "DEMOSTRATIVO",
    "ejemplo visual",
    "sin datos reales",
    "caso demo",
    "DEMO-000",
    "DEMO-CLINICA-001",
    "paciente demostrativo",
    "clínica demostrativa",
    "preview de informe simulado",
    "panel operativo simulado",
    "dashboard ficticio",
    "informe inventado",
    "datos ficticios visibles",
  ];

  for (const text of prohibited) {
    assert.equal(source.includes(text), false, `public layout must not contain ${text}`);
  }

  assert.equal(source.includes("ROUTES.dashboard"), false);
  assert.equal(source.includes('"/dashboard"'), false);
  assert.equal(source.includes("admin_session_id"), false);
});
