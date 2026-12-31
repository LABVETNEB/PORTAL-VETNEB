# Perfil de Empresa de Google de VETNEB

Todo listo para copiar y pegar. Crear el perfil, aceptar las condiciones de Google y verificarlo lo hace Nico con la
cuenta de Google del laboratorio: Google pide demostrar que se tiene acceso al local.

## 1. Antes de empezar

1. Buscar `VETNEB Villa María` en Google Maps. Si ya aparece una ficha, elegir **Reclamar esta empresa** en lugar de crear
   otra: dos fichas del mismo lugar se perjudican entre sí.
2. Entrar en <https://business.google.com/> con la cuenta del laboratorio, no con una personal.
3. Tener a mano el celular: la verificación más común es un video del frente, el cartel y el interior.

## 2. Datos

| Campo | Valor |
| --- | --- |
| Nombre | `VETNEB` |
| Categoría principal | Escribir `laboratorio` y elegir **Laboratorio veterinario**; si Google no la ofrece, **Laboratorio** |
| Dirección | `Blvd. Italia 274, Villa María, Córdoba` |
| Zona de servicio | `Argentina` (además de la dirección, porque recibe muestras de todo el país) |
| Teléfono | `+54 9 353 413-8946` |
| Sitio web | `https://www.vetneb.com.ar/` |
| Enlace para consultas | `https://www.vetneb.com.ar/contacto` |
| Horario | Lunes a viernes de 8:00 a 17:00. Sábado y domingo cerrado |

El nombre va solo, como figura en el cartel. Agregar «laboratorio patológico veterinario Villa María» al nombre es motivo
de suspensión.

## 3. Descripción (617 caracteres; el máximo es 750)

```text
Laboratorio de patología veterinaria en Villa María, Córdoba. Estudiamos biopsias, piezas quirúrgicas y muestras de células de perros, gatos y otros animales para ayudar a su veterinario a llegar al diagnóstico: histopatología, citología, tinciones especiales, hematología y hemoparásitos.

Trabajamos con clínicas y profesionales de todo el país. Coordinamos la recepción de muestras, mostramos en qué etapa está cada estudio y entregamos los informes por nuestro portal, con acceso para la clínica y para la familia de la mascota.

Las muestras las envía su veterinario. VETNEB es una marca registrada ante el INPI.
```

## 4. Servicios

Cargar uno por renglón: `Histopatología veterinaria`, `Citología veterinaria`, `Tinciones especiales`,
`Hematología veterinaria`, `Diagnóstico de hemoparásitos`, `Recepción y derivación de muestras`.

## 5. Fotos

Al menos seis, propias y sin datos de pacientes ni etiquetas legibles: frente con el cartel, recepción de muestras,
microscopio en uso, procesamiento, equipo de trabajo y logo cuadrado (`frontend/public/icons/icon-512x512.png`).

## 6. Después de verificarlo

- Responder todas las reseñas, sin nombrar al paciente ni comentar resultados.
- Cargar los feriados en **Horario especial**.
- Si cambian el teléfono, la dirección o el horario, cambiarlos también en `frontend/src/lib/lab-identity.ts` y
  `frontend/src/components/layout/Footer.tsx`. Google compara los dos.

El sitio ya publica los mismos datos para Google (`getOrganizationJsonLd` en `frontend/src/lib/seo.ts`).
