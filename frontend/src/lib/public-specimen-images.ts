import type { StaticImageData } from "next/image";

// Static imports: each file is published under a content-hashed URL, so
// replacing an image is overwriting its file and no stale copy survives.
import inicioAnatomiaPatologica from "../../public/images/muestras/inicio-anatomia-patologica.webp";
import inicioInformesSeguros from "../../public/images/muestras/inicio-informes-seguros.webp";
import inicioRedProfesional from "../../public/images/muestras/inicio-red-profesional.webp";
import inicioFlujoOperativo from "../../public/images/muestras/inicio-flujo-operativo.webp";
import inicioEstudioAnatomopatologico from "../../public/images/muestras/inicio-estudio-anatomopatologico.webp";
import inicioEstudioCitologico from "../../public/images/muestras/inicio-estudio-citologico.webp";
import inicioTincionesEspeciales from "../../public/images/muestras/inicio-tinciones-especiales.webp";
import inicioDiagnosticoIntegral from "../../public/images/muestras/inicio-diagnostico-integral.webp";
import serviciosAnatomopatologia from "../../public/images/muestras/servicios-anatomopatologia.webp";
import serviciosCitologia from "../../public/images/muestras/servicios-citologia.webp";
import serviciosTinciones from "../../public/images/muestras/servicios-tinciones.webp";
import serviciosDiagnosticoIntegral from "../../public/images/muestras/servicios-diagnostico-integral.webp";
import serviciosInformes from "../../public/images/muestras/servicios-informes.webp";
import clinicasRecepcionInformes from "../../public/images/muestras/clinicas-recepcion-informes.webp";
import clinicasBusqueda from "../../public/images/muestras/clinicas-busqueda.webp";
import clinicasLogistica from "../../public/images/muestras/clinicas-logistica.webp";
import clinicasAccesoSeguro from "../../public/images/muestras/clinicas-acceso-seguro.webp";
import clinicasUsuarios from "../../public/images/muestras/clinicas-usuarios.webp";
import clinicasPerfilPublico from "../../public/images/muestras/clinicas-perfil-publico.webp";
import informesConsulta from "../../public/images/muestras/informes-consulta.webp";
import informesSeguimiento from "../../public/images/muestras/informes-seguimiento.webp";
import informesComunicacion from "../../public/images/muestras/informes-comunicacion.webp";
import perfil1 from "../../public/images/muestras/perfil-1.webp";
import perfil2 from "../../public/images/muestras/perfil-2.webp";
import perfil3 from "../../public/images/muestras/perfil-3.webp";

export type SpecimenTone = "blue" | "teal" | "amber" | "slate" | "cyan";

export type SpecimenImage = {
  image: StaticImageData;
  tone: SpecimenTone;
  /** Point of interest as fractions of width and height; the lens centres it. */
  focus: { x: number; y: number };
};

const CENTER = { x: 0.5, y: 0.5 };

export const SPECIMEN_IMAGES = {
  "inicio-anatomia-patologica": { image: inicioAnatomiaPatologica, tone: "blue", focus: CENTER },
  "inicio-informes-seguros": { image: inicioInformesSeguros, tone: "slate", focus: CENTER },
  "inicio-red-profesional": { image: inicioRedProfesional, tone: "cyan", focus: CENTER },
  "inicio-flujo-operativo": { image: inicioFlujoOperativo, tone: "teal", focus: CENTER },
  "inicio-estudio-anatomopatologico": { image: inicioEstudioAnatomopatologico, tone: "blue", focus: CENTER },
  "inicio-estudio-citologico": { image: inicioEstudioCitologico, tone: "teal", focus: CENTER },
  "inicio-tinciones-especiales": { image: inicioTincionesEspeciales, tone: "amber", focus: CENTER },
  "inicio-diagnostico-integral": { image: inicioDiagnosticoIntegral, tone: "slate", focus: CENTER },
  "servicios-anatomopatologia": { image: serviciosAnatomopatologia, tone: "blue", focus: CENTER },
  "servicios-citologia": { image: serviciosCitologia, tone: "teal", focus: CENTER },
  "servicios-tinciones": { image: serviciosTinciones, tone: "amber", focus: CENTER },
  "servicios-diagnostico-integral": { image: serviciosDiagnosticoIntegral, tone: "slate", focus: CENTER },
  "servicios-informes": { image: serviciosInformes, tone: "cyan", focus: CENTER },
  "clinicas-recepcion-informes": { image: clinicasRecepcionInformes, tone: "blue", focus: CENTER },
  "clinicas-busqueda": { image: clinicasBusqueda, tone: "teal", focus: CENTER },
  "clinicas-logistica": { image: clinicasLogistica, tone: "amber", focus: CENTER },
  "clinicas-acceso-seguro": { image: clinicasAccesoSeguro, tone: "blue", focus: CENTER },
  "clinicas-usuarios": { image: clinicasUsuarios, tone: "slate", focus: CENTER },
  "clinicas-perfil-publico": { image: clinicasPerfilPublico, tone: "teal", focus: CENTER },
  "informes-consulta": { image: informesConsulta, tone: "blue", focus: CENTER },
  "informes-seguimiento": { image: informesSeguimiento, tone: "teal", focus: CENTER },
  "informes-comunicacion": { image: informesComunicacion, tone: "slate", focus: CENTER },
  "perfil-1": { image: perfil1, tone: "teal", focus: CENTER },
  "perfil-2": { image: perfil2, tone: "blue", focus: CENTER },
  "perfil-3": { image: perfil3, tone: "cyan", focus: CENTER },
} as const satisfies Record<string, SpecimenImage>;

export type SpecimenImageName = keyof typeof SPECIMEN_IMAGES;
