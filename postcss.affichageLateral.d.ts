// Types du module de construction des styles (lot 5, affichage ordinateur à l'horizontale).
import type { Plugin } from "postcss";

export const LATERAL: string;
export function scopeSelector(selector: string, condition: string): string;
export function mediaKind(params: string): "desktop" | "narrow" | null;
declare function affichageLateral(): Plugin;
declare namespace affichageLateral { const postcss: true; }
export default affichageLateral;
