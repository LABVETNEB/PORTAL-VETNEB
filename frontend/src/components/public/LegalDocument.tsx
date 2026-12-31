import type { ReactNode } from "react";

import { PublicLayout } from "@/components/layout/PublicLayout";
import { PublicRouteControl } from "@/components/public/PublicRouteControl";

export type LegalSection = { id: string; title: string; body: ReactNode };

type LegalDocumentProps = {
  title: string;
  lead: string;
  updatedAt: string;
  sections: readonly LegalSection[];
};

/** Plain reading page: index at the start, one heading per question. */
export function LegalDocument({ title, lead, updatedAt, sections }: LegalDocumentProps) {
  return (
    <PublicLayout showFaq={false}>
      <article className="public-section public-legal" aria-labelledby="legal-title">
        <header>
          <h1 id="legal-title" className="public-title">
            {title}
          </h1>
          <p className="public-lead">{lead}</p>
          <p className="public-legal-date">Última actualización: {updatedAt}</p>
        </header>

        <nav aria-label="Contenido de esta página">
          <ol>
            {sections.map(({ id, title: sectionTitle }) => (
              <li key={id}>
                <PublicRouteControl href={`#${id}`} variant="bare" className="public-text-link">
                  {sectionTitle}
                </PublicRouteControl>
              </li>
            ))}
          </ol>
        </nav>

        {sections.map(({ id, title: sectionTitle, body }) => (
          <section key={id} id={id} aria-labelledby={`${id}-title`}>
            <h2 id={`${id}-title`}>{sectionTitle}</h2>
            {body}
          </section>
        ))}
      </article>
    </PublicLayout>
  );
}
