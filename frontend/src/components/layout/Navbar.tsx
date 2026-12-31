import { Fragment } from "react";

import { NavbarMenuDismiss } from "@/components/layout/NavbarMenuDismiss";
import { PublicPillArrow } from "@/components/public/PublicPill";
import { PublicRouteControl } from "@/components/public/PublicRouteControl";
import { ThemeModeToggle } from "@/components/theme/ThemeModeToggle";
import { ACCESS_REQUEST_HREF, ROUTES } from "@/lib/routes";

const navLinks = [
  { label: "Servicios", href: ROUTES.servicios },
  { label: "Buscar veterinaria", href: ROUTES.profesionales },
  { label: "Clínicas", href: ROUTES.clinicas },
  { label: "Particulares", href: ROUTES.particulares },
  { label: "Contacto", href: ROUTES.contacto },
  { label: "Precios", href: ROUTES.precios },
];

const mobileNavLinks = [{ label: "Inicio", href: ROUTES.home }, ...navLinks];

export function Navbar() {
  return (
    <header className="public-header">
      <div className="public-header-bar">
        <details className="public-menu xl:hidden" data-public-menu>
          <summary className="public-menu-toggle" aria-label="Abrir navegación VETNEB">
            <span>VETNEB</span>
            <span className="public-menu-lines" aria-hidden="true" />
          </summary>
          <nav className="public-menu-panel" aria-label="Navegación mobile">
            <ul>
              {mobileNavLinks.map((link) => (
                <li key={link.href}>
                  <PublicRouteControl
                    href={link.href}
                    variant="bare"
                    className="public-menu-link"
                    activeClassName="public-menu-link-current"
                  >
                    {link.label}
                  </PublicRouteControl>
                </li>
              ))}
            </ul>
            <PublicRouteControl
              href={ACCESS_REQUEST_HREF}
              variant="bare"
              className="public-pill public-pill-teal sm:hidden"
            >
              Solicitar acceso
              <PublicPillArrow />
            </PublicRouteControl>
          </nav>
          <NavbarMenuDismiss />
        </details>

        <nav className="public-header-nav hidden xl:flex" aria-label="Navegación principal">
          {navLinks.map((link) => (
            <Fragment key={link.href}>
              <PublicRouteControl
                href={link.href}
                variant="bare"
                className="public-header-link"
                activeClassName="public-header-link-current"
              >
                {link.label}
              </PublicRouteControl>
              {link.href === ROUTES.clinicas && (
                <PublicRouteControl
                  href={ROUTES.home}
                  variant="bare"
                  className="public-header-brand"
                >
                  VETNEB
                </PublicRouteControl>
              )}
            </Fragment>
          ))}
        </nav>

        <div className="public-header-tools">
          <ThemeModeToggle className="public-header-theme" />
          <PublicRouteControl
            href={ROUTES.login}
            variant="bare"
            className="public-pill public-pill-small public-pill-line"
          >
            Iniciar sesión
            <PublicPillArrow />
          </PublicRouteControl>
          <PublicRouteControl
            href={ACCESS_REQUEST_HREF}
            variant="bare"
            className="public-pill public-pill-small public-pill-teal hidden sm:inline-flex xl:hidden 2xl:inline-flex"
          >
            Solicitar acceso
            <PublicPillArrow />
          </PublicRouteControl>
        </div>
      </div>
    </header>
  );
}
