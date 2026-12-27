import { cn } from "@/lib/utils";

export interface SpecimenStage {
  step: number;
  title: string;
  detail: string;
  protocol?: string;
}

interface SpecimenJourneySectionProps {
  stages: SpecimenStage[];
  /** `grid` reads left to right on wide screens; `timeline` always reads down. */
  variant?: "grid" | "timeline";
  className?: string;
}

/** The line that fills while scrolling is pure CSS (`styles/public/pages.css`). */
export function SpecimenJourneySection({
  stages,
  variant = "grid",
  className,
}: SpecimenJourneySectionProps) {
  return (
    <ol
      aria-label="Etapas del recorrido de la muestra"
      data-specimen-journey={variant}
      className={cn(
        "public-steps public-steps-trail",
        variant === "grid" && "public-steps-row",
        className,
      )}
    >
      {stages.map((stage) => (
        <li key={stage.step} data-specimen-stage={stage.step}>
          <span data-specimen-stage-number className="public-steps-number" aria-hidden="true">
            {stage.step}
          </span>
          <div data-specimen-stage-content>
            <h3>{stage.title}</h3>
            <p>{stage.detail}</p>
            {stage.protocol && <span className="public-chip">{stage.protocol}</span>}
          </div>
        </li>
      ))}
    </ol>
  );
}
