export const PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_MAX_ATTEMPTS = 60;
// Techo del endpoint por ventana. Cuenta sólo consultas que llegan a la base; las
// servidas desde caché no lo consumen.
export const PUBLIC_PROFESSIONALS_SEARCH_GLOBAL_CEILING = 9_000;
export const PUBLIC_PROFESSIONALS_SEARCH_RATE_LIMIT_ERROR_MESSAGE =
  "Demasiadas consultas al directorio público. Intente más tarde.";

export const PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_MAX_ATTEMPTS = 60;
export const PUBLIC_PROFESSIONAL_DETAIL_GLOBAL_CEILING = 9_000;
export const PUBLIC_PROFESSIONAL_DETAIL_RATE_LIMIT_ERROR_MESSAGE =
  "Demasiadas consultas al perfil público. Intente más tarde.";

export const PUBLIC_GUIDE_EVENTS_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const PUBLIC_GUIDE_EVENTS_RATE_LIMIT_MAX_ATTEMPTS = 120;
export const PUBLIC_GUIDE_EVENTS_GLOBAL_CEILING = 18_000;
