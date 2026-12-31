import { Plus } from "lucide-react";

import { PublicCopyButton } from "@/components/public/PublicCopyButton";
import { PublicPillArrow } from "@/components/public/PublicPill";
import {
  PublicExternalControl,
  PublicRouteControl,
} from "@/components/public/PublicRouteControl";
import { LAB } from "@/lib/lab-identity";
import { ACCESS_REQUEST_HREF, ROUTES } from "@/lib/routes";

const faqItems = [
  {
    question: "¿Cuánto tiempo se realiza la fijación en formol?",
    answer:
      "La muestra biológica debe incorporarse inmediatamente después de la extracción a formol al 10% en buen estado. En especímenes de gran tamaño se deben realizar cortes para aumentar la permeabilidad del fijador. Considerando esto, el tiempo de fijación recomendado es de 48-72 horas.",
  },
  {
    question: "¿Cómo se envía la muestra?",
    answer:
      "La muestra biológica debe enviarse en bolsa tipo ziploc, previamente fijada en formol 10% 48-72hs.",
  },
  {
    question: "¿Dónde debo enviar la muestra?",
    answer: "El envío debe coordinarse previo contacto vía Web o WhatsApp.",
  },
  {
    question: "¿Cuánto tiempo lleva realizar el estudio hasta el informe?",
    answer:
      "El tiempo depende de la complejidad del caso. El tiempo límite para informe es de 15 días hábiles contando desde recepción de muestra. Actividad: lunes a viernes. No se realizan informes preliminares.",
  },
  {
    question: "¿Cuál es el costo de estudio?",
    answer:
      "El costo del estudio dependerá del estudio a realizar. Dicho monto será entregado de manera particular y personal cuando se requiera. Existe un costo básico y, dependiendo la complejidad, incrementará su costo por utilización de tinciones especiales.",
  },
];

const labInfo = [
  "Blvd. Italia 274 - Villa María - Córdoba",
  "Horario: Lunes a viernes de 8 a 17hs",
];

const footerLinks = [
  { label: "Servicios", href: ROUTES.servicios },
  { label: "Buscar veterinaria", href: ROUTES.profesionales },
  { label: "Clínicas", href: ROUTES.clinicas },
  { label: "Particulares", href: ROUTES.particulares },
  { label: "Contacto", href: ROUTES.contacto },
  { label: "Precios", href: ROUTES.precios },
];

const accessLinks = [
  { label: "Iniciar sesión", href: ROUTES.login },
  { label: "Acceso particulares", href: ROUTES.particulares },
  { label: "Solicitar acceso", href: ACCESS_REQUEST_HREF },
  { label: "Verificar un informe", href: ROUTES.verificar },
];

const legalLinks = [
  { label: "Política de privacidad", href: ROUTES.privacidad },
  { label: "Términos y condiciones", href: ROUTES.terminos },
];

const mapsLocationUrl =
  "https://www.google.com/maps?q=Blvd.%20Italia%20274%2C%20Villa%20Maria%2C%20Cordoba%2C%20Argentina";
const PUBLIC_MAPS_EMBED_SRC =
  "https://www.google.com/maps?output=embed&q=Blvd.%20Italia%20274%2C%20Villa%20Maria%2C%20Cordoba%2C%20Argentina";

export function FooterFaq() {
  return (
    <section className="public-faq" aria-labelledby="footer-faq-heading">
      <div className="public-faq-grid">
        <h2 id="footer-faq-heading">Preguntas frecuentes:</h2>

        <div>
          {faqItems.map((item) => (
            <details key={item.question} name="public-faq">
              <summary>
                <span>{item.question}</span>
                <span className="public-faq-icon" aria-hidden="true">
                  <Plus />
                </span>
              </summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  const year = new Date().getFullYear();
  // Server-only double key: real deployments never set both, so production
  // always renders the live embed. Only e2e:ci against `next start` sets
  // both, keeping the run hermetic (no maps.googleapis.com network activity
  // blocking Playwright's networkidle wait).
  const disableExternalEmbedsForE2e =
    process.env.CI === "true" &&
    process.env.VETNEB_E2E_DISABLE_EXTERNAL_EMBEDS === "1";
  // Same identifier and JSX shape (`src={mapsEmbedUrl}`) as the always-on
  // embed; only the bound value changes, and only the `src` attribute is
  // affected — never the element type — so a server/client disagreement on
  // `disableExternalEmbedsForE2e` (server-only env vars are invisible
  // client-side) can only ever produce a harmless attribute diff, not a
  // hydration type-mismatch.
  const mapsEmbedUrl = disableExternalEmbedsForE2e
    ? undefined
    : PUBLIC_MAPS_EMBED_SRC;

  return (
    <footer className="public-footer" role="contentinfo">
      <div className="public-footer-grid">
        <section aria-labelledby="footer-lab-info-heading">
          <h2 id="footer-lab-info-heading">Servicio Patológico VETNEB</h2>

          <address>
            <ul>
              <li>
                <span>{labInfo[0]}</span>
                <PublicCopyButton
                  label="dirección"
                  value="Blvd. Italia 274, Villa María, Córdoba"
                />
              </li>
              <li>{labInfo[1]}</li>
              <li>
                <span>
                  WhatsApp:{" "}
                  <PublicExternalControl
                    href="https://wa.me/5493534138946"
                    target="_blank"
                    className="public-footer-inline"
                  >
                    3534138946
                  </PublicExternalControl>
                </span>
                <PublicCopyButton label="número de WhatsApp" value="3534138946" />
              </li>
              <li>
                <span>
                  Mail:{" "}
                  <PublicExternalControl
                    href="mailto:lab.vetneb@gmail.com"
                    target="_self"
                    className="public-footer-inline"
                  >
                    lab.vetneb@gmail.com
                  </PublicExternalControl>
                </span>
                <PublicCopyButton label="mail" value="lab.vetneb@gmail.com" />
              </li>
            </ul>
          </address>
        </section>

        <nav aria-label="Navegación secundaria">
          <h3>Navegación</h3>
          <ul>
            {footerLinks.map((link) => (
              <li key={link.href}>
                <PublicRouteControl
                  href={link.href}
                  variant="bare"
                  className="public-footer-link"
                >
                  {link.label}
                </PublicRouteControl>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <h3>Acceso</h3>
          <ul>
            {accessLinks.map((link) => (
              <li key={link.label}>
                <PublicRouteControl
                  href={link.href}
                  variant="bare"
                  className="public-footer-link"
                >
                  {link.label}
                </PublicRouteControl>
              </li>
            ))}
          </ul>
        </div>

        <div className="public-footer-map">
          <div className="public-footer-map-crop">
            <iframe
              title="Mapa de ubicación de Servicio Patológico VETNEB"
              src={mapsEmbedUrl}
              data-e2e-external-embed-disabled={
                disableExternalEmbedsForE2e ? "true" : undefined
              }
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              aria-hidden="true"
              tabIndex={-1}
              className="pointer-events-none"
            />
          </div>
          <div className="public-footer-map-info">
            <h3>Ubicación</h3>
            <p>Blvd. Italia 274, Villa María</p>
            <p>Córdoba, Argentina</p>
            <PublicExternalControl
              href={mapsLocationUrl}
              target="_blank"
              className="public-pill public-pill-small public-pill-light"
            >
              Ver ubicación en Maps
              <PublicPillArrow />
            </PublicExternalControl>
          </div>
        </div>
      </div>

      <div className="public-footer-legal">
        <p>
          &copy; {year} {LAB.trademark}. Todos los derechos reservados. {LAB.trademarkNotice}
        </p>
        <nav aria-label="Información legal">
          <ul>
            {legalLinks.map((link) => (
              <li key={link.href}>
                <PublicRouteControl
                  href={link.href}
                  variant="bare"
                  className="public-footer-inline"
                >
                  {link.label}
                </PublicRouteControl>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
