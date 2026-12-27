import type { SpecimenInkPalette } from "@/lib/specimen-ink";

const NAVY = [16, 60, 96] as const;
const BLUE = [21, 82, 131] as const;
const CYAN = [24, 146, 191] as const;
const TEAL = [28, 130, 123] as const;
const DEEP_TEAL = [20, 92, 87] as const;
const LIGHT_TEAL = [104, 206, 194] as const;
const LIGHT_CYAN = [92, 190, 222] as const;
const AMBER = [228, 161, 37] as const;

type HeroInk = { palette: SpecimenInkPalette; scale: number; spread?: number; seed: number };

function ink(base: SpecimenInkPalette["base"], light: SpecimenInkPalette["light"], core: SpecimenInkPalette["core"], grain: number): HeroInk {
  return { palette: { base, light, core }, scale: 1 + (grain - 3) * 0.09, seed: grain * 13 };
}

/** Brand colours of the stain behind each public hero. */
export const HERO_INK = {
  inicio: { ...ink(TEAL, [150, 215, 222], NAVY, 5.5), spread: 1.5 },
  servicios: ink(DEEP_TEAL, TEAL, LIGHT_TEAL, 7),
  profesionales: ink(NAVY, CYAN, [120, 205, 226], 4),
  clinicas: ink(NAVY, BLUE, [60, 175, 170], 6),
  particulares: ink(NAVY, DEEP_TEAL, LIGHT_TEAL, 6),
  contacto: ink(NAVY, BLUE, LIGHT_CYAN, 9),
  precios: ink(NAVY, DEEP_TEAL, AMBER, 5),
  login: ink(NAVY, BLUE, LIGHT_CYAN, 5),
  histopatologia: ink(NAVY, BLUE, [90, 200, 210], 12),
  citologia: ink(DEEP_TEAL, TEAL, LIGHT_TEAL, 4),
  laboratorio: ink(NAVY, BLUE, LIGHT_CYAN, 11),
  informes: ink(DEEP_TEAL, BLUE, LIGHT_CYAN, 6),
} as const satisfies Record<string, HeroInk>;
