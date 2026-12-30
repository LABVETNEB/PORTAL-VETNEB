# Smoke produccion publico

Valida que los endpoints publicos de produccion responden correctamente sin requerir credenciales.
No reemplaza el smoke autenticado (`pnpm smoke:staging`) ni el smoke local (`pnpm smoke:test`).

## Endpoints validados

- `GET https://api.vetneb.com.ar/health` — HTTP 200, `success=true`
- `GET https://www.vetneb.com.ar/` — HTTP 200
- `GET https://www.vetneb.com.ar/robots.txt` — HTTP 200
- `GET https://www.vetneb.com.ar/sitemap.xml` — HTTP 200, contiene la dirección del sitio y todas las fichas publicadas
- `GET https://www.vetneb.com.ar/favicon.ico` — HTTP 200, body no vacío, magic bytes ICO `00 00 01 00`
- `GET https://www.vetneb.com.ar` + `/profesionales`, `/verificar`, `/privacidad`, `/terminos` — HTTP 200
- `GET https://api.vetneb.com.ar/api/public/guide/directory` — HTTP 200 (migración 0035)
- `GET https://api.vetneb.com.ar/api/public/report-seals/<código inexistente>` — HTTP 404 «Código no encontrado»
  (migración 0036)

## Ejecucion

Terminal 1:

```powershell
pnpm smoke:prod:public
```

Override de URLs (opcional, sin trailing slash):

```powershell
$env:PROD_FRONTEND_URL = "https://www.vetneb.com.ar"
$env:PROD_API_URL = "https://api.vetneb.com.ar"
pnpm smoke:prod:public
```

## Notas

- No requiere credenciales ni secretos.
- Sale con exit code 1 ante cualquier falla.
- Espera hasta 90 segundos por pedido: el frontend se duerme en el plan gratuito de Render.
- Registrar evidencia sanitizada del resultado en `docs/production-readiness-evidence.md` (P0-022).
