import type { Metadata } from "next";

import { LegalDocument, type LegalSection } from "@/components/public/LegalDocument";
import { PublicExternalControl } from "@/components/public/PublicRouteControl";
import { LAB } from "@/lib/lab-identity";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata(
  "Política de Privacidad",
  "Qué datos personales usa Portal VETNEB, para qué, con quién los comparte y cómo pedir su acceso, corrección o eliminación.",
  "/privacidad",
);

const SECTIONS: readonly LegalSection[] = [
  {
    id: "responsable",
    title: "Quién es responsable de sus datos",
    body: (
      <>
        <p>
          El responsable es {LAB.name}, laboratorio de patología veterinaria, con domicilio en {LAB.streetAddress},{" "}
          {LAB.city}, {LAB.province}, Argentina. {LAB.trademarkNotice}
        </p>
        <p>
          Para cualquier consulta sobre sus datos, escriba a{" "}
          <PublicExternalControl href={`mailto:${LAB.email}`} target="_self" className="public-text-link">
            {LAB.email}
          </PublicExternalControl>{" "}
          con el asunto «Datos personales».
        </p>
      </>
    ),
  },
  {
    id: "datos",
    title: "Qué datos usamos y para qué",
    body: (
      <ul>
        <li>
          <strong>Si nos escribe por el formulario de contacto:</strong> nombre, email, clínica (si la indica) y su
          mensaje. Los usamos sólo para responderle. El nombre, el email y el mensaje son obligatorios; sin ellos no
          podemos contestar.
        </li>
        <li>
          <strong>Si es una clínica con cuenta:</strong> datos de la clínica, usuarios, email y las acciones que cada
          usuario realiza en el portal. Los usamos para dar el servicio y para que quede constancia de quién hizo qué.
        </li>
        <li>
          <strong>Si su mascota tiene un estudio con nosotros:</strong> apellido del tutor, nombre y datos del animal,
          muestra, seguimiento e informe. Los carga su clínica o el laboratorio, para hacer el estudio y entregarlo.
        </li>
        <li>
          <strong>Si su clínica figura en la guía de veterinarias:</strong> los datos que la propia clínica decide
          publicar: nombre, foto, dirección, teléfono, email, horarios y equipo de trabajo. Son públicos y la clínica
          puede cambiarlos o quitarlos cuando quiera.
        </li>
        <li>
          <strong>Si usa «Cerca de mí»:</strong> su navegador le pide permiso y nos envía una zona aproximada, de
          alrededor de un kilómetro. La usamos para ordenar las clínicas en ese momento y no la guardamos.
        </li>
        <li>
          <strong>Si activa los avisos en su celular o computadora:</strong> la dirección técnica que le asigna su
          navegador para recibirlos. Los avisos no incluyen nombres ni resultados. Se desactivan desde el mismo botón.
        </li>
        <li>
          <strong>Por seguridad:</strong> dirección IP y tipo de navegador en los ingresos y en las acciones de las
          cuentas, para detectar accesos indebidos.
        </li>
      </ul>
    ),
  },
  {
    id: "no-hacemos",
    title: "Lo que no hacemos",
    body: (
      <>
        <p>
          No vendemos ni alquilamos datos personales. No usamos publicidad ni cookies de seguimiento. No publicamos
          informes ni datos de pacientes.
        </p>
        <p>
          Contamos cuántas veces se visita o se contacta una clínica de la guía con números totales por día, sin
          registrar quién fue.
        </p>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies y datos guardados en su equipo",
    body: (
      <p>
        Usamos sólo las cookies necesarias para mantener abierta su sesión cuando ingresa como clínica, laboratorio o
        particular. Además, su navegador guarda preferencias como el tema claro u oscuro. Los mapas son de Google,
        OpenFreeMap y OpenStreetMap: al mostrarlos, esos servicios reciben su dirección IP según sus propias políticas.
      </p>
    ),
  },
  {
    id: "terceros",
    title: "Con quién los compartimos",
    body: (
      <>
        <p>
          El informe y su seguimiento los ven la clínica que pidió el estudio, el laboratorio y las personas a las que
          se les entregó un código o un enlace de acceso.
        </p>
        <p>
          Usamos proveedores de alojamiento, base de datos, archivos y correo electrónico para que el portal funcione.
          Tratan los datos por cuenta nuestra y pueden tener sus servidores fuera de la Argentina. También entregamos
          datos cuando una autoridad competente lo exige por ley.
        </p>
      </>
    ),
  },
  {
    id: "conservacion",
    title: "Cuánto tiempo los guardamos",
    body: (
      <p>
        Los informes y su seguimiento se conservan mientras sean necesarios para la atención del animal, para la clínica
        y para cumplir obligaciones legales y profesionales. Los datos de una cuenta, mientras esté activa. Los mensajes
        de contacto, mientras dure la consulta. Los códigos de acceso y las sesiones vencen solos.
      </p>
    ),
  },
  {
    id: "derechos",
    title: "Sus derechos",
    body: (
      <>
        <p>
          Puede pedirnos ver sus datos, corregirlos, actualizarlos o eliminarlos. Es gratis. Escríbanos al email de
          arriba indicando qué necesita; podemos pedirle que acredite su identidad para no entregar datos a otra
          persona. Respondemos los pedidos de acceso dentro de los 10 días corridos y los de corrección o eliminación
          dentro de los 5 días hábiles. Si una ley nos obliga a conservar un dato, se lo vamos a explicar.
        </p>
        <p>
          El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma
          gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto,
          conforme lo establecido en el artículo 14, inciso 3 de la Ley N° 25.326.
        </p>
        <p>
          LA AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene
          la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos
          por incumplimiento de las normas vigentes en materia de protección de datos personales.
        </p>
      </>
    ),
  },
  {
    id: "seguridad",
    title: "Cómo los cuidamos",
    body: (
      <p>
        La conexión con el portal es cifrada, las contraseñas se guardan de forma que nadie puede leerlas, cada clínica
        accede sólo a sus propios estudios y los archivos se entregan con enlaces que vencen. Ningún sistema es
        infalible: si nota algo extraño, avísenos cuanto antes.
      </p>
    ),
  },
  {
    id: "cambios",
    title: "Cambios en esta política",
    body: (
      <p>
        Si cambiamos la forma en que usamos sus datos, actualizaremos esta página y la fecha del comienzo. Si el cambio
        es importante, lo avisaremos en el portal.
      </p>
    ),
  },
];

export default function PrivacidadPage() {
  return (
    <LegalDocument
      title="Política de privacidad"
      lead="Qué datos usamos, para qué y cómo pedir que los corrijamos o eliminemos."
      updatedAt="30 de diciembre de 2026"
      sections={SECTIONS}
    />
  );
}
