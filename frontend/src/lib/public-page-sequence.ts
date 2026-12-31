/** Reading order of the public site and the stain that identifies each page. */
export const PUBLIC_PAGES = {
  "/": { label: "Inicio", ink: "inicio", next: "/servicios" },
  "/servicios": { label: "Servicios", ink: "servicios", next: "/profesionales" },
  "/profesionales": { label: "Buscar veterinaria", ink: "profesionales", next: "/clinicas" },
  "/clinicas": { label: "Clínicas", ink: "clinicas", next: "/particulares" },
  "/particulares": { label: "Particulares", ink: "particulares", next: "/contacto" },
  "/contacto": { label: "Contacto", ink: "contacto", next: "/precios" },
  "/precios": { label: "Precios", ink: "precios", next: "/" },
  "/histopatologia-veterinaria": { label: "Histopatología", ink: "histopatologia", next: "/citologia-veterinaria" },
  "/citologia-veterinaria": { label: "Citología", ink: "citologia", next: "/laboratorio-patologico-veterinario" },
  "/laboratorio-patologico-veterinario": { label: "Laboratorio", ink: "laboratorio", next: "/informes-veterinarios" },
  "/informes-veterinarios": { label: "Informes", ink: "informes", next: "/clinicas" },
} as const;

export type PublicPagePath = keyof typeof PUBLIC_PAGES;

/** Resolves a path or href to its page; a professional profile belongs to the directory. */
export function publicPagePath(href: string): PublicPagePath | null {
  const path = href.split(/[?#]/)[0];

  if (path.startsWith("/profesionales/")) return "/profesionales";

  return Object.hasOwn(PUBLIC_PAGES, path) ? (path as PublicPagePath) : null;
}

export function nextPublicPage(pathname: string): PublicPagePath {
  const current = publicPagePath(pathname);

  return current ? PUBLIC_PAGES[current].next : "/";
}

/** Share of the page change gained by one wheel event, from 0 to 1. */
export function pullAfterWheel(pull: number, deltaY: number, isNotch: boolean): number {
  return Math.min(1, pull + (isNotch ? 0.34 : deltaY / 700));
}
