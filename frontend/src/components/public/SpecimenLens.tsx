import "@/styles/public/specimen.css";

import Image from "next/image";
import type { CSSProperties } from "react";

import { SPECIMEN_IMAGES, type SpecimenImageName } from "@/lib/public-specimen-images";
import { lensPhotoBox } from "@/lib/specimen-reveal-geometry";
import { cn } from "@/lib/utils";

type SpecimenLensProps = {
  name: SpecimenImageName;
  className?: string;
};

/** Round, decorative specimen sample. The visible copy next to it names it. */
export function SpecimenLens({ name, className }: SpecimenLensProps) {
  const { image, focus, tone } = SPECIMEN_IMAGES[name];
  const box = lensPhotoBox(image, focus);
  const style: CSSProperties = {
    left: `${box.left}%`,
    top: `${box.top}%`,
    width: `${box.width}%`,
    height: `${box.height}%`,
    transformOrigin: `${focus.x * 100}% ${focus.y * 100}%`,
  };

  return (
    <span
      aria-hidden="true"
      className={cn("public-specimen-lens", className)}
      data-specimen-lens={name}
      data-specimen-tone={tone}
    >
      <Image src={image} alt="" sizes="(max-width: 768px) 240px, 400px" className="public-specimen-photo" style={style} />
    </span>
  );
}
