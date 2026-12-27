import { ArrowRight } from "lucide-react";

/** Round end of a `public-pill` control; the arrow leaves and re-enters on hover. */
export function PublicPillArrow() {
  return (
    <span className="public-pill-icon" aria-hidden="true">
      <ArrowRight />
      <ArrowRight />
    </span>
  );
}
