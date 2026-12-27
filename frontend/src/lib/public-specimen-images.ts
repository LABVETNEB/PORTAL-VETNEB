import type { StaticImageData } from "next/image";

// Static imports: each file is published under a content-hashed URL, so
// replacing an image is overwriting its file and no stale copy survives.
// Then run frontend/scripts/build-specimen-lenses.mjs for its small copy.
import inicioAnatomiaPatologica from "../../public/images/muestras/inicio-anatomia-patologica.webp";
import inicioAnatomiaPatologicaLente from "../../public/images/muestras-lente/inicio-anatomia-patologica.webp";
import inicioInformesSeguros from "../../public/images/muestras/inicio-informes-seguros.webp";
import inicioInformesSegurosLente from "../../public/images/muestras-lente/inicio-informes-seguros.webp";
import inicioRedProfesional from "../../public/images/muestras/inicio-red-profesional.webp";
import inicioRedProfesionalLente from "../../public/images/muestras-lente/inicio-red-profesional.webp";
import inicioFlujoOperativo from "../../public/images/muestras/inicio-flujo-operativo.webp";
import inicioFlujoOperativoLente from "../../public/images/muestras-lente/inicio-flujo-operativo.webp";
import inicioEstudioAnatomopatologico from "../../public/images/muestras/inicio-estudio-anatomopatologico.webp";
import inicioEstudioAnatomopatologicoLente from "../../public/images/muestras-lente/inicio-estudio-anatomopatologico.webp";
import inicioEstudioCitologico from "../../public/images/muestras/inicio-estudio-citologico.webp";
import inicioEstudioCitologicoLente from "../../public/images/muestras-lente/inicio-estudio-citologico.webp";
import inicioTincionesEspeciales from "../../public/images/muestras/inicio-tinciones-especiales.webp";
import inicioTincionesEspecialesLente from "../../public/images/muestras-lente/inicio-tinciones-especiales.webp";
import inicioDiagnosticoIntegral from "../../public/images/muestras/inicio-diagnostico-integral.webp";
import inicioDiagnosticoIntegralLente from "../../public/images/muestras-lente/inicio-diagnostico-integral.webp";
import serviciosAnatomopatologia from "../../public/images/muestras/servicios-anatomopatologia.webp";
import serviciosAnatomopatologiaLente from "../../public/images/muestras-lente/servicios-anatomopatologia.webp";
import serviciosCitologia from "../../public/images/muestras/servicios-citologia.webp";
import serviciosCitologiaLente from "../../public/images/muestras-lente/servicios-citologia.webp";
import serviciosTinciones from "../../public/images/muestras/servicios-tinciones.webp";
import serviciosTincionesLente from "../../public/images/muestras-lente/servicios-tinciones.webp";
import serviciosDiagnosticoIntegral from "../../public/images/muestras/servicios-diagnostico-integral.webp";
import serviciosDiagnosticoIntegralLente from "../../public/images/muestras-lente/servicios-diagnostico-integral.webp";
import serviciosInformes from "../../public/images/muestras/servicios-informes.webp";
import serviciosInformesLente from "../../public/images/muestras-lente/servicios-informes.webp";
import clinicasRecepcionInformes from "../../public/images/muestras/clinicas-recepcion-informes.webp";
import clinicasRecepcionInformesLente from "../../public/images/muestras-lente/clinicas-recepcion-informes.webp";
import clinicasBusqueda from "../../public/images/muestras/clinicas-busqueda.webp";
import clinicasBusquedaLente from "../../public/images/muestras-lente/clinicas-busqueda.webp";
import clinicasLogistica from "../../public/images/muestras/clinicas-logistica.webp";
import clinicasLogisticaLente from "../../public/images/muestras-lente/clinicas-logistica.webp";
import clinicasAccesoSeguro from "../../public/images/muestras/clinicas-acceso-seguro.webp";
import clinicasAccesoSeguroLente from "../../public/images/muestras-lente/clinicas-acceso-seguro.webp";
import clinicasUsuarios from "../../public/images/muestras/clinicas-usuarios.webp";
import clinicasUsuariosLente from "../../public/images/muestras-lente/clinicas-usuarios.webp";
import clinicasPerfilPublico from "../../public/images/muestras/clinicas-perfil-publico.webp";
import clinicasPerfilPublicoLente from "../../public/images/muestras-lente/clinicas-perfil-publico.webp";
import informesConsulta from "../../public/images/muestras/informes-consulta.webp";
import informesConsultaLente from "../../public/images/muestras-lente/informes-consulta.webp";
import informesSeguimiento from "../../public/images/muestras/informes-seguimiento.webp";
import informesSeguimientoLente from "../../public/images/muestras-lente/informes-seguimiento.webp";
import informesComunicacion from "../../public/images/muestras/informes-comunicacion.webp";
import informesComunicacionLente from "../../public/images/muestras-lente/informes-comunicacion.webp";
import perfil1 from "../../public/images/muestras/perfil-1.webp";
import perfil1Lente from "../../public/images/muestras-lente/perfil-1.webp";
import perfil2 from "../../public/images/muestras/perfil-2.webp";
import perfil2Lente from "../../public/images/muestras-lente/perfil-2.webp";
import perfil3 from "../../public/images/muestras/perfil-3.webp";
import perfil3Lente from "../../public/images/muestras-lente/perfil-3.webp";

export type SpecimenTone = "blue" | "teal" | "amber" | "slate" | "cyan";

export type SpecimenImage = {
  /** Whole photo, for the open card. */
  image: StaticImageData;
  /** Small copy, for the round sample. */
  lens: StaticImageData;
  tone: SpecimenTone;
  /** Point of interest as fractions of width and height; the lens centres it. */
  focus: { x: number; y: number };
};

const CENTER = { x: 0.5, y: 0.5 };

export const SPECIMEN_IMAGES = {
  "inicio-anatomia-patologica": { image: inicioAnatomiaPatologica, lens: inicioAnatomiaPatologicaLente, tone: "blue", focus: CENTER },
  "inicio-informes-seguros": { image: inicioInformesSeguros, lens: inicioInformesSegurosLente, tone: "slate", focus: CENTER },
  "inicio-red-profesional": { image: inicioRedProfesional, lens: inicioRedProfesionalLente, tone: "cyan", focus: CENTER },
  "inicio-flujo-operativo": { image: inicioFlujoOperativo, lens: inicioFlujoOperativoLente, tone: "teal", focus: CENTER },
  "inicio-estudio-anatomopatologico": { image: inicioEstudioAnatomopatologico, lens: inicioEstudioAnatomopatologicoLente, tone: "blue", focus: CENTER },
  "inicio-estudio-citologico": { image: inicioEstudioCitologico, lens: inicioEstudioCitologicoLente, tone: "teal", focus: CENTER },
  "inicio-tinciones-especiales": { image: inicioTincionesEspeciales, lens: inicioTincionesEspecialesLente, tone: "amber", focus: CENTER },
  "inicio-diagnostico-integral": { image: inicioDiagnosticoIntegral, lens: inicioDiagnosticoIntegralLente, tone: "slate", focus: CENTER },
  "servicios-anatomopatologia": { image: serviciosAnatomopatologia, lens: serviciosAnatomopatologiaLente, tone: "blue", focus: CENTER },
  "servicios-citologia": { image: serviciosCitologia, lens: serviciosCitologiaLente, tone: "teal", focus: CENTER },
  "servicios-tinciones": { image: serviciosTinciones, lens: serviciosTincionesLente, tone: "amber", focus: CENTER },
  "servicios-diagnostico-integral": { image: serviciosDiagnosticoIntegral, lens: serviciosDiagnosticoIntegralLente, tone: "slate", focus: CENTER },
  "servicios-informes": { image: serviciosInformes, lens: serviciosInformesLente, tone: "cyan", focus: CENTER },
  "clinicas-recepcion-informes": { image: clinicasRecepcionInformes, lens: clinicasRecepcionInformesLente, tone: "blue", focus: CENTER },
  "clinicas-busqueda": { image: clinicasBusqueda, lens: clinicasBusquedaLente, tone: "teal", focus: CENTER },
  "clinicas-logistica": { image: clinicasLogistica, lens: clinicasLogisticaLente, tone: "amber", focus: CENTER },
  "clinicas-acceso-seguro": { image: clinicasAccesoSeguro, lens: clinicasAccesoSeguroLente, tone: "blue", focus: CENTER },
  "clinicas-usuarios": { image: clinicasUsuarios, lens: clinicasUsuariosLente, tone: "slate", focus: CENTER },
  "clinicas-perfil-publico": { image: clinicasPerfilPublico, lens: clinicasPerfilPublicoLente, tone: "teal", focus: CENTER },
  "informes-consulta": { image: informesConsulta, lens: informesConsultaLente, tone: "blue", focus: CENTER },
  "informes-seguimiento": { image: informesSeguimiento, lens: informesSeguimientoLente, tone: "teal", focus: CENTER },
  "informes-comunicacion": { image: informesComunicacion, lens: informesComunicacionLente, tone: "slate", focus: CENTER },
  "perfil-1": { image: perfil1, lens: perfil1Lente, tone: "teal", focus: CENTER },
  "perfil-2": { image: perfil2, lens: perfil2Lente, tone: "blue", focus: CENTER },
  "perfil-3": { image: perfil3, lens: perfil3Lente, tone: "cyan", focus: CENTER },
} as const satisfies Record<string, SpecimenImage>;

export type SpecimenImageName = keyof typeof SPECIMEN_IMAGES;
