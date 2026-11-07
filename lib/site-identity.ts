import type { AsciiFieldPattern } from "@/components/ascii/ascii-field";
import type { SymbolHeroConfig } from "@/components/ascii/symbol-hero";

/** What differs between the Parallax wiki sites' art. Everything else is shared. */
export const SITE_ASCII: {
  fieldPattern: AsciiFieldPattern;
  fieldGlyphs: string;
} = {
  fieldPattern: "rings",
  fieldGlyphs: ".·:;+",
};

export const SITE_HERO: SymbolHeroConfig = {
  src: "/hero/david.webp",
  label: "The face of Michelangelo's David, drawn in fine white dots, his hair breaking into letters",
  aspect: 1.142,
  pulseOrigin: [0.52, 0.42],
  glyphs: "historyarchiverecordmemoryeventyear1504",
  dissolve: { x: 0.7, y: 0.2, radius: 0.15, angle: -0.2 },
};
