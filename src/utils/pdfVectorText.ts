/**
 * PDF en VRAI TEXTE (22/12/2026).
 *
 * Avant : la page HTML du PDF était photographiée (html2canvas) puis collée en image : on ne pouvait ni chercher,
 * ni copier, ni sélectionner un nom ou une date. Maintenant, la même page HTML (même mise en page, même découpe
 * en pages) est redessinée dans le PDF :
 * - chaque morceau de texte est écrit en vrai texte, à la place exacte mesurée dans la page (une ligne = un morceau) ;
 * - les fonds, les cadres et les traits sont dessinés en traits (vectoriels), nets à tous les zooms ;
 * - seules les vraies images restent des images (logo, photo, graphiques).
 *
 * Polices : Helvetica et Times du lecteur PDF (rien à embarquer, accents français compris). Un morceau qui contient
 * un signe absent de ces polices (−, →, ≥…) est écrit avec Liberation Sans (licence libre, mêmes largeurs
 * qu'Helvetica), embarquée dans le PDF seulement dans ce cas.
 *
 * Bascule de secours : `PDF_VECTOR_TEXT_ENABLED = false` remet l'ancien moteur (photo) pour tous les PDF.
 */
import type jsPDF from "jspdf";
import { pdfVectorTrialAccount } from "./pdfVectorTrial";

/** Bascule générale : false = tous les PDF reviennent à l'ancien moteur (image), sans autre changement. */
export const PDF_VECTOR_TEXT_ENABLED = true;

let vectorTextOverride: boolean | null = null;

/** Essais seulement (comparaison avant / après) : force l'ancien (false) ou le nouveau (true) moteur pour tous les PDF. */
export function setPdfVectorTextOverride(value: boolean | null) {
  vectorTextOverride = value;
}

/** Moteur utilisé pour un PDF : nouveau si la bascule générale est ouverte et que ce PDF est passé en vrai texte. */
export function pdfVectorTextActive(requested: boolean) {
  return PDF_VECTOR_TEXT_ENABLED && (vectorTextOverride ?? (requested || pdfVectorTrialAccount()));
}

type Rgba = readonly [number, number, number, number];

/** Fonctions de jsPDF utilisées ici et absentes de la déclaration réduite du projet (`vite-env.d.ts`). */
export type VectorPdfDoc = Omit<InstanceType<typeof jsPDF>, "text" | "rect" | "roundedRect" | "line" | "addImage"> & {
  text(text: string, x: number, y: number, options?: { baseline?: "alphabetic" | "top"; horizontalScale?: number }): unknown;
  rect(x: number, y: number, width: number, height: number, style?: string | null): unknown;
  roundedRect(x: number, y: number, width: number, height: number, rx: number, ry: number, style?: string | null): unknown;
  line(x1: number, y1: number, x2: number, y2: number, style?: string | null): unknown;
  addImage(imageData: string | HTMLCanvasElement, format: string, x: number, y: number, width: number, height: number, alias?: string, compression?: "NONE" | "FAST" | "MEDIUM" | "SLOW"): unknown;
  getTextWidth(text: string): number;
  setLineWidth(width: number): unknown;
  setLineDashPattern(pattern: number[], phase: number): unknown;
  setLineCap(style: "butt" | "round" | "square" | number): unknown;
  saveGraphicsState(): unknown;
  restoreGraphicsState(): unknown;
  clip(): unknown;
  discardPath(): unknown;
  setGState(state: unknown): unknown;
  GState: new (parameters: { opacity?: number; "stroke-opacity"?: number }) => unknown;
  addFileToVFS(name: string, base64: string): unknown;
  addFont(fileName: string, fontName: string, fontStyle: string, fontWeight?: string | number, encoding?: string): unknown;
  getFontList(): Record<string, string[]>;
};

/* ------------------------------------------------------------------ */
/* Éléments à dessiner, mesurés en pixels CSS depuis le haut de la page */
/* ------------------------------------------------------------------ */

type Box = { x: number; y: number; w: number; h: number };

export type PdfVectorItem =
  | ({ kind: "fill"; color: Rgba; radius: number } & Box)
  | ({ kind: "stroke"; color: Rgba; radius: number; lineWidth: number; dash: "solid" | "dashed" | "dotted" } & Box)
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; color: Rgba; lineWidth: number; dash: "dashed" | "dotted"; y: number; h: number }
  | ({ kind: "image"; dataUrl: string; format: "PNG" | "JPEG" } & Box)
  | ({ kind: "raster" } & Box)
  | ({ kind: "clip-push"; radius: number } & Box)
  | { kind: "clip-pop"; y: number; h: number }
  | ({ kind: "text"; text: string; baseline: number; sizePx: number; bold: boolean; italic: boolean; family: PdfVectorFamily; color: Rgba; words?: Array<{ text: string; x: number; w: number }> } & Box);

export type PdfVectorFamily = "sans" | "serif" | "mono";

/** Placement d'une tranche de la page HTML sur une page du PDF. */
export type PdfVectorSlice = {
  /** Tranche de la page HTML (pixels CSS depuis le haut). */
  top: number;
  bottom: number;
  /** Millimètres par pixel CSS. */
  scale: number;
  /** Position (mm) du coin haut-gauche de la tranche sur la page du PDF. */
  x: number;
  y: number;
};

/* ------------------------------ Couleurs ------------------------------ */

export function parseCssColor(value: string | null | undefined): Rgba | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (text === "transparent" || text === "none" || text === "") return null;
  const rgb = text.match(/^rgba?\(([^)]+)\)$/);
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const channel = (part: string) => part.endsWith("%") ? Math.round(parseFloat(part) * 2.55) : Math.round(parseFloat(part));
    const alpha = parts[3] === undefined ? 1 : parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    const color = [channel(parts[0]), channel(parts[1]), channel(parts[2]), Number.isFinite(alpha) ? alpha : 1] as const;
    if (color.slice(0, 3).some((part) => !Number.isFinite(part))) return null;
    return color[3] <= 0.004 ? null : color;
  }
  const hex = text.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    const digits = hex[1].length <= 4 ? hex[1].split("").map((digit) => digit + digit).join("") : hex[1];
    const alpha = digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1;
    return alpha <= 0.004 ? null : [parseInt(digits.slice(0, 2), 16), parseInt(digits.slice(2, 4), 16), parseInt(digits.slice(4, 6), 16), alpha];
  }
  return null;
}

/* ------------------------------ Texte ------------------------------ */

/** Signes de la page de codes Windows-1252 (WinAnsi) au-delà de l'ASCII : écrits avec Helvetica/Times du lecteur PDF. */
const WIN_ANSI_EXTRA = new Set(Array.from("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"));

/** Espaces fines et signes invisibles : remplacés pour rester dans les polices du lecteur PDF. */
export function normalizePdfVectorText(text: string) {
  return text
    .normalize("NFC")
    .replace(/[\u202f\u2007\u2009\u200a]/g, "\u00a0")
    .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "");
}

/** Vrai si tout le texte s'écrit avec les polices standard du lecteur PDF (Helvetica, Times). */
export function isWinAnsiText(text: string) {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) continue;
    if (WIN_ANSI_EXTRA.has(character)) continue;
    return false;
  }
  return true;
}

/** Applique `text-transform` comme le navigateur (le DOM garde le texte d'origine). */
export function applyCssTextTransform(text: string, transform: string) {
  if (transform === "uppercase") return text.toLocaleUpperCase("fr");
  if (transform === "lowercase") return text.toLocaleLowerCase("fr");
  if (transform === "capitalize") return text.replace(/(^|[\s\-'’(«"])(\p{L})/gu, (_match, before: string, letter: string) => before + letter.toLocaleUpperCase("fr"));
  return text;
}

export function pdfVectorFamily(fontFamily: string): PdfVectorFamily {
  const first = fontFamily.split(",")[0]?.replace(/["']/g, "").trim().toLowerCase() ?? "";
  if (/mono|courier|consolas/.test(first)) return "mono";
  if (/times|georgia|cambria|garamond|antiqua|palatino|serif/.test(first) && !/sans/.test(first)) return "serif";
  return "sans";
}

/* ------------------------------ Dégradés (horaire : heure réservée rayée) ------------------------------ */

type GradientStop = { color: string; position: number };

/** Lit `linear-gradient(135deg, rgb(...) 25%, ...)` (forme calculée par le navigateur). */
export function parseLinearGradient(value: string): { angle: number; stops: GradientStop[] } | null {
  const match = value.trim().match(/^linear-gradient\((.*)\)$/i);
  if (!match) return null;
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of match[1]) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else current += character;
  }
  if (current.trim()) parts.push(current.trim());
  let angle = 180;
  const directions: Record<string, number> = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270, "to top right": 45, "to right top": 45, "to bottom right": 135, "to right bottom": 135, "to bottom left": 225, "to left bottom": 225, "to top left": 315, "to left top": 315 };
  if (/^-?[\d.]+deg$/.test(parts[0] ?? "")) angle = parseFloat(parts.shift() ?? "180");
  else if (directions[parts[0] ?? ""] !== undefined) angle = directions[parts.shift() ?? ""];
  const stops: GradientStop[] = [];
  parts.forEach((part, index) => {
    const stop = part.match(/^(.*\))\s*(-?[\d.]+%)?$/) ?? part.match(/^(\S+)\s*(-?[\d.]+%)?$/);
    if (!stop) return;
    const position = stop[2] !== undefined ? parseFloat(stop[2]) / 100 : parts.length === 1 ? 0 : index / (parts.length - 1);
    stops.push({ color: stop[1].trim(), position: Math.min(1, Math.max(0, position)) });
  });
  for (let index = 1; index < stops.length; index++) stops[index].position = Math.max(stops[index].position, stops[index - 1].position);
  return stops.length >= 2 ? { angle, stops } : null;
}

/** Points de départ et d'arrivée d'un dégradé CSS d'angle donné dans un carré w × h. */
export function linearGradientLine(angleDeg: number, w: number, h: number) {
  const angle = (angleDeg * Math.PI) / 180;
  const length = Math.abs(w * Math.sin(angle)) + Math.abs(h * Math.cos(angle));
  const dx = (Math.sin(angle) * length) / 2;
  const dy = (-Math.cos(angle) * length) / 2;
  return { x0: w / 2 - dx, y0: h / 2 - dy, x1: w / 2 + dx, y1: h / 2 + dy };
}

function gradientImage(element: HTMLElement, style: CSSStyleDeclaration, box: Box, background: Rgba | null): string | null {
  const gradient = parseLinearGradient(style.backgroundImage);
  if (!gradient || box.w < 1 || box.h < 1) return null;
  const sizes = style.backgroundSize.split(/\s+/).map((part) => part.endsWith("px") ? parseFloat(part) : NaN);
  const tileW = Number.isFinite(sizes[0]) && sizes[0] > 0 ? sizes[0] : box.w;
  const tileH = Number.isFinite(sizes[1]) && sizes[1] > 0 ? sizes[1] : Number.isFinite(sizes[0]) && sizes[0] > 0 ? sizes[0] : box.h;
  const ratio = 4;
  const tile = element.ownerDocument.createElement("canvas");
  tile.width = Math.max(1, Math.round(tileW * ratio));
  tile.height = Math.max(1, Math.round(tileH * ratio));
  const tileContext = tile.getContext("2d");
  const canvas = element.ownerDocument.createElement("canvas");
  canvas.width = Math.max(1, Math.round(box.w * ratio));
  canvas.height = Math.max(1, Math.round(box.h * ratio));
  const context = canvas.getContext("2d");
  if (!tileContext || !context) return null;
  const line = linearGradientLine(gradient.angle, tile.width, tile.height);
  const fill = tileContext.createLinearGradient(line.x0, line.y0, line.x1, line.y1);
  for (const stop of gradient.stops) fill.addColorStop(stop.position, stop.color);
  tileContext.fillStyle = fill;
  tileContext.fillRect(0, 0, tile.width, tile.height);
  if (background) {
    context.fillStyle = `rgba(${background[0]},${background[1]},${background[2]},${background[3]})`;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const pattern = context.createPattern(tile, style.backgroundRepeat.startsWith("no-repeat") ? "no-repeat" : "repeat");
  if (!pattern) return null;
  context.fillStyle = pattern;
  context.fillRect(0, 0, canvas.width, canvas.height);
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

/* ------------------------------ Pseudo-éléments ------------------------------ */

const PSEUDO_OFF_CLASS = "acadea-pdf-pseudo-off";

/**
 * Les ::before / ::after ne se mesurent pas : avant le dessin, chacun devient un vrai élément au même endroit
 * et au même style (exemple : le trait pointillé « Découper ici » du reçu). L'image de contrôle de la découpe
 * en pages est faite après : elle reste identique.
 */
export function materializePdfPseudoElements(root: HTMLElement) {
  const view = root.ownerDocument.defaultView;
  if (!view) return;
  const elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))];
  const created: Array<() => void> = [];
  for (const element of elements) {
    if (element.closest("svg")) continue;
    for (const pseudo of ["::before", "::after"] as const) {
      const style = view.getComputedStyle(element, pseudo);
      const content = style.content;
      if (!content || content === "none" || content === "normal") continue;
      const span = root.ownerDocument.createElement("span");
      span.setAttribute("data-pdf-pseudo", pseudo);
      span.setAttribute("aria-hidden", "true");
      let cssText = "";
      for (let index = 0; index < style.length; index++) {
        const property = style[index];
        if (property === "content") continue;
        cssText += `${property}:${style.getPropertyValue(property)};`;
      }
      span.style.cssText = cssText;
      const literal = content.match(/^"(.*)"$/s) ?? content.match(/^'(.*)'$/s);
      span.textContent = literal ? literal[1].replace(/\\([0-9a-f]{1,6})\s?/gi, (_match, code: string) => String.fromCodePoint(parseInt(code, 16))).replace(/\\(.)/g, "$1") : "";
      created.push(() => (pseudo === "::before" ? element.prepend(span) : element.append(span)));
    }
  }
  // Puces et numéros des listes : dessinés par le navigateur sans être du texte ; ils deviennent du vrai texte à la même place.
  for (const item of Array.from(root.querySelectorAll<HTMLLIElement>("li"))) {
    const style = view.getComputedStyle(item);
    if (style.display !== "list-item" || style.listStyleType === "none" || style.listStyleImage !== "none") continue;
    const list = item.parentElement;
    const position = list ? Array.from(list.children).filter((child) => child.tagName === "LI").indexOf(item) + (list instanceof HTMLOListElement ? list.start : 1) : 1;
    const marker = style.listStyleType === "decimal" ? `${position}.` : style.listStyleType === "circle" ? "◦" : style.listStyleType === "square" ? "▪" : "•";
    created.push(() => {
      const span = root.ownerDocument.createElement("span");
      span.setAttribute("data-pdf-marker", "");
      span.setAttribute("aria-hidden", "true");
      span.textContent = marker;
      span.style.cssText = "position:absolute;top:0;right:100%;padding-right:0.5em;white-space:nowrap;text-indent:0;";
      if (view.getComputedStyle(item).position === "static") item.style.position = "relative";
      item.style.listStyleType = "none";
      item.prepend(span);
    });
  }
  if (!created.length) return;
  for (const insert of created) insert();
  const style = root.ownerDocument.createElement("style");
  style.textContent = `.${PSEUDO_OFF_CLASS}::before, .${PSEUDO_OFF_CLASS}::after { content: none !important; display: none !important; }`;
  root.prepend(style);
  for (const span of Array.from(root.querySelectorAll<HTMLElement>("[data-pdf-pseudo]"))) span.parentElement?.classList.add(PSEUDO_OFF_CLASS);
}

/* ------------------------------ Lecture de la page ------------------------------ */

type FontMetrics = { ascent: number; descent: number };

function fontMetricsReader(documentRef: Document) {
  const canvas = documentRef.createElement("canvas");
  const context = canvas.getContext("2d");
  const cache = new Map<string, FontMetrics>();
  return (style: CSSStyleDeclaration): FontMetrics => {
    const size = parseFloat(style.fontSize) || 12;
    const font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
    const known = cache.get(font);
    if (known) return known;
    let metrics: FontMetrics = { ascent: size * 0.905, descent: size * 0.212 };
    if (context) {
      context.font = font;
      const measured = context.measureText("Hg");
      if (measured.fontBoundingBoxAscent > 0) metrics = { ascent: measured.fontBoundingBoxAscent, descent: measured.fontBoundingBoxDescent };
    }
    cache.set(font, metrics);
    return metrics;
  };
}

function isWhite(character: string) {
  return /[\s]/.test(character) && character !== "\u00a0";
}

type TextWord = { text: string; left: number; right: number };
type TextFragment = { text: string; left: number; top: number; right: number; bottom: number; words?: TextWord[] };

/**
 * Morceaux de texte d'un nœud, un par ligne affichée, avec leur place exacte.
 * `withWords` (texte justifié) : chaque mot garde aussi sa place, car les espaces entre les mots sont élargis.
 */
function textFragments(node: Text, preserveSpaces: boolean, withWords = false): TextFragment[] {
  const data = node.data;
  let start = 0;
  let end = data.length;
  while (start < end && isWhite(data[start])) start += 1;
  while (end > start && isWhite(data[end - 1])) end -= 1;
  if (start >= end) return [];
  const range = node.ownerDocument.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);
  const collapse = (text: string) => preserveSpaces ? text.replace(/[\r\n]/g, "") : text.replace(/[\s]+/g, (spaces) => spaces.includes("\u00a0") ? spaces : " ");
  if (!rects.length) return [];
  if (rects.length === 1 && !withWords) {
    const rect = rects[0];
    return [{ text: collapse(data.slice(start, end)), left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }];
  }
  // Plusieurs lignes (ou texte justifié) : chaque lettre est mesurée pour savoir sur quelle ligne elle tombe.
  const fragments: TextFragment[] = [];
  let current: TextFragment | null = null;
  let word: TextWord | null = null;
  let pendingSpace = false;
  const closeWord = () => {
    if (current && word) (current.words ??= []).push(word);
    word = null;
  };
  const finish = () => {
    closeWord();
    if (current && current.text.trim()) fragments.push({ ...current, text: preserveSpaces ? current.text : current.text.replace(/ +$/, "") });
    current = null;
    pendingSpace = false;
  };
  for (let index = start; index < end; index++) {
    const character = data[index];
    const code = character.charCodeAt(0);
    // Paire de substitution (signe hors du plan de base) : mesurée en une fois.
    const width = code >= 0xd800 && code <= 0xdbff && index + 1 < end ? 2 : 1;
    const value = data.slice(index, index + width);
    if (width === 2) index += 1;
    if (character === "\n" || character === "\r") {
      finish();
      continue;
    }
    if (isWhite(character) && !preserveSpaces) {
      pendingSpace = true;
      closeWord();
      continue;
    }
    range.setStart(node, index - width + 1);
    range.setEnd(node, index + 1);
    const rect = Array.from(range.getClientRects()).find((item) => item.width > 0 || item.height > 0);
    if (!rect || rect.height <= 0) continue;
    const line = current as TextFragment | null;
    const sameLine = line !== null && Math.abs(rect.top - line.top) < rect.height * 0.5 && rect.left >= line.right - rect.height * 0.25;
    if (!sameLine || line === null) {
      finish();
      current = { text: value, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
      if (withWords) word = { text: value, left: rect.left, right: rect.right };
      continue;
    }
    line.text += (pendingSpace ? " " : "") + value;
    line.right = Math.max(line.right, rect.right);
    line.top = Math.min(line.top, rect.top);
    line.bottom = Math.max(line.bottom, rect.bottom);
    if (withWords) {
      if (!word || preserveSpaces && isWhite(character)) {
        closeWord();
        word = { text: value, left: rect.left, right: rect.right };
      } else {
        (word as TextWord).text += value;
        (word as TextWord).right = Math.max((word as TextWord).right, rect.right);
      }
    }
    pendingSpace = false;
  }
  finish();
  return fragments;
}

function px(value: string) {
  const number = parseFloat(value);
  return Number.isFinite(number) ? number : 0;
}

function uniformRadius(style: CSSStyleDeclaration, box: Box) {
  const radii = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].map((value) => {
    const first = value.split(/\s+/)[0] ?? "0";
    return first.endsWith("%") ? (parseFloat(first) / 100) * Math.min(box.w, box.h) : px(first);
  });
  const largest = Math.max(...radii);
  return Math.min(largest, box.w / 2, box.h / 2);
}

async function imageDataUrl(image: HTMLImageElement, width: number, height: number): Promise<{ dataUrl: string; format: "PNG" | "JPEG" } | null> {
  if (!image.complete || !image.naturalWidth) {
    try {
      await image.decode();
    } catch {
      return null;
    }
  }
  if (!image.naturalWidth || !image.naturalHeight) return null;
  const jpeg = /^data:image\/jpe?g/i.test(image.src) || /\.jpe?g(\?|$)/i.test(image.src);
  // Assez de points pour une impression nette, sans grossir le fichier : 4 points par pixel CSS au plus.
  const ratio = Math.min(4, Math.max(1, Math.min(image.naturalWidth / Math.max(1, width), image.naturalHeight / Math.max(1, height))));
  const canvas = image.ownerDocument.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const context = canvas.getContext("2d");
  if (!context) return null;
  if (jpeg) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  try {
    return jpeg ? { dataUrl: canvas.toDataURL("image/jpeg", 0.9), format: "JPEG" } : { dataUrl: canvas.toDataURL("image/png"), format: "PNG" };
  } catch {
    return null;
  }
}

/** Place de l'image affichée dans sa boîte (`object-fit`). */
function objectFitBox(content: Box, naturalWidth: number, naturalHeight: number, fit: string): Box {
  if (!naturalWidth || !naturalHeight || (fit !== "contain" && fit !== "scale-down")) return content;
  const scale = Math.min(content.w / naturalWidth, content.h / naturalHeight, fit === "scale-down" ? 1 : Infinity);
  const w = naturalWidth * scale;
  const h = naturalHeight * scale;
  return { x: content.x + (content.w - w) / 2, y: content.y + (content.h - h) / 2, w, h };
}

/**
 * Lit toute la page HTML déjà mise en page et liste, dans l'ordre de dessin, les fonds, cadres, images et textes.
 * Positions en pixels CSS depuis le coin haut-gauche de `root`.
 */
export async function collectPdfVectorItems(root: HTMLElement): Promise<PdfVectorItem[]> {
  const view = root.ownerDocument.defaultView;
  if (!view) return [];
  const origin = root.getBoundingClientRect();
  const metricsOf = fontMetricsReader(root.ownerDocument);
  const shapes: PdfVectorItem[] = [];
  const texts: PdfVectorItem[] = [];
  const relative = (rect: DOMRect | DOMRectReadOnly): Box => ({ x: rect.left - origin.left, y: rect.top - origin.top, w: rect.width, h: rect.height });

  const visit = async (element: Element, opacity: number): Promise<void> => {
    const style = view.getComputedStyle(element);
    if (style.display === "none") return;
    if (element instanceof HTMLStyleElement || element instanceof HTMLScriptElement || element instanceof HTMLTemplateElement) return;
    const ownOpacity = opacity * (parseFloat(style.opacity) || (style.opacity === "0" ? 0 : 1));
    if (ownOpacity <= 0.004) return;
    const visible = style.visibility !== "hidden" && style.visibility !== "collapse";
    const tag = element.tagName.toLowerCase();

    // Graphiques (SVG, canvas) : gardés en image, découpés dans l'image de contrôle.
    if (tag === "svg" || tag === "canvas" || tag === "video" || tag === "iframe") {
      if (visible) {
        const box = relative(element.getBoundingClientRect());
        if (box.w > 0 && box.h > 0) shapes.push({ kind: "raster", ...box });
      }
      return;
    }

    let clipPushed = false;
    if (element instanceof HTMLElement && element !== root) {
      const rects = style.display === "inline" ? Array.from(element.getClientRects()) : [element.getBoundingClientRect()];
      const cell = (tag === "td" || tag === "th") && element.closest("table") && view.getComputedStyle(element.closest("table") as Element).borderCollapse === "collapse";
      for (const rect of rects) {
        const box = relative(rect);
        if (box.w <= 0 || box.h <= 0) continue;
        const borderTop = style.borderTopStyle !== "none" && style.borderTopStyle !== "hidden" ? px(style.borderTopWidth) : 0;
        const borderRight = style.borderRightStyle !== "none" && style.borderRightStyle !== "hidden" ? px(style.borderRightWidth) : 0;
        const borderBottom = style.borderBottomStyle !== "none" && style.borderBottomStyle !== "hidden" ? px(style.borderBottomWidth) : 0;
        const borderLeft = style.borderLeftStyle !== "none" && style.borderLeftStyle !== "hidden" ? px(style.borderLeftWidth) : 0;
        const radius = cell ? 0 : uniformRadius(style, box);
        if (visible) {
          const background = parseCssColor(style.backgroundColor);
          const fillBox = cell
            ? { x: box.x + borderLeft / 2, y: box.y + borderTop / 2, w: box.w - (borderLeft + borderRight) / 2, h: box.h - (borderTop + borderBottom) / 2 }
            : box;
          const gradient = style.backgroundImage && style.backgroundImage !== "none" && element instanceof HTMLElement ? gradientImage(element, style, fillBox, background) : null;
          if (gradient) shapes.push({ kind: "image", dataUrl: gradient, format: "PNG", ...fillBox });
          else if (background) shapes.push({ kind: "fill", color: withOpacity(background, ownOpacity), radius, ...fillBox });

          const sides = [
            { width: borderTop, color: style.borderTopColor, lineStyle: style.borderTopStyle },
            { width: borderRight, color: style.borderRightColor, lineStyle: style.borderRightStyle },
            { width: borderBottom, color: style.borderBottomColor, lineStyle: style.borderBottomStyle },
            { width: borderLeft, color: style.borderLeftColor, lineStyle: style.borderLeftStyle },
          ];
          const uniform = sides.every((side) => side.width === sides[0].width && side.color === sides[0].color && side.lineStyle === sides[0].lineStyle);
          if (!cell && uniform && sides[0].width > 0 && (radius > 0 || sides[0].lineStyle !== "solid")) {
            const color = parseCssColor(sides[0].color);
            const width = sides[0].width;
            if (color) shapes.push({ kind: "stroke", color: withOpacity(color, ownOpacity), radius: Math.max(0, radius - width / 2), lineWidth: width, dash: dashOf(sides[0].lineStyle), x: box.x + width / 2, y: box.y + width / 2, w: box.w - width, h: box.h - width });
          } else {
            const tableCell = cell ? (element as HTMLTableCellElement) : null;
            const firstRow = tableCell ? isFirstTableRow(tableCell) : true;
            const firstColumn = tableCell ? tableCell.cellIndex === 0 : true;
            sides.forEach((side, index) => {
              if (side.width <= 0) return;
              // Tableau à bordures fusionnées : chaque trait n'est dessiné qu'une fois, par la case du haut / de gauche (comme le navigateur).
              if (cell && ((index === 0 && !firstRow) || (index === 3 && !firstColumn))) return;
              const color = parseCssColor(side.color);
              if (!color) return;
              const half = cell ? side.width / 2 : 0;
              const strip: Box = index === 0 ? { x: box.x - (cell ? borderLeft / 2 : 0), y: box.y - half, w: box.w + (cell ? (borderLeft + borderRight) / 2 : 0), h: side.width }
                : index === 1 ? { x: box.x + box.w - side.width + half, y: box.y - (cell ? borderTop / 2 : 0), w: side.width, h: box.h + (cell ? (borderTop + borderBottom) / 2 : 0) }
                  : index === 2 ? { x: box.x - (cell ? borderLeft / 2 : 0), y: box.y + box.h - side.width + half, w: box.w + (cell ? (borderLeft + borderRight) / 2 : 0), h: side.width }
                    : { x: box.x - half, y: box.y - (cell ? borderTop / 2 : 0), w: side.width, h: box.h + (cell ? (borderTop + borderBottom) / 2 : 0) };
              if (side.lineStyle === "solid" || side.lineStyle === "double" || side.lineStyle === "groove" || side.lineStyle === "ridge" || side.lineStyle === "inset" || side.lineStyle === "outset") {
                shapes.push({ kind: "fill", color: withOpacity(color, ownOpacity), radius: 0, ...strip });
              } else {
                const horizontal = index === 0 || index === 2;
                const x1 = horizontal ? strip.x : strip.x + strip.w / 2;
                const y1 = horizontal ? strip.y + strip.h / 2 : strip.y;
                shapes.push({ kind: "line", x1, y1, x2: horizontal ? strip.x + strip.w : x1, y2: horizontal ? y1 : strip.y + strip.h, color: withOpacity(color, ownOpacity), lineWidth: side.width, dash: side.lineStyle === "dotted" ? "dotted" : "dashed", y: strip.y, h: strip.h });
              }
            });
          }
        }

        if (tag === "img" && visible) {
          const image = element as HTMLImageElement;
          const content: Box = { x: box.x + borderLeft + px(style.paddingLeft), y: box.y + borderTop + px(style.paddingTop), w: box.w - borderLeft - borderRight - px(style.paddingLeft) - px(style.paddingRight), h: box.h - borderTop - borderBottom - px(style.paddingTop) - px(style.paddingBottom) };
          const placed = objectFitBox(content, image.naturalWidth, image.naturalHeight, style.objectFit);
          const data = placed.w > 0 && placed.h > 0 ? await imageDataUrl(image, placed.w, placed.h) : null;
          shapes.push(data ? { kind: "image", dataUrl: data.dataUrl, format: data.format, ...placed } : { kind: "raster", ...box });
        }
        if (rects.length === 1 && (style.overflow === "hidden" || style.overflowX === "hidden" || style.overflow === "clip") && radius > 0) {
          shapes.push({ kind: "clip-push", radius, ...box });
          clipPushed = true;
        }
      }
    }

    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (!visible) continue;
        const color = parseCssColor(style.color);
        if (!color) continue;
        const preserve = style.whiteSpace === "pre" || style.whiteSpace === "pre-wrap" || style.whiteSpace === "break-spaces";
        const justify = style.textAlign === "justify";
        const fragments = textFragments(child as Text, preserve, justify);
        if (!fragments.length) continue;
        const sizePx = parseFloat(style.fontSize) || 12;
        const metrics = metricsOf(style);
        const bold = (parseInt(style.fontWeight, 10) || (style.fontWeight === "bold" ? 700 : 400)) >= 600;
        const italic = style.fontStyle === "italic" || style.fontStyle.startsWith("oblique");
        const family = pdfVectorFamily(style.fontFamily);
        for (const fragment of fragments) {
          const text = normalizePdfVectorText(applyCssTextTransform(fragment.text, style.textTransform));
          if (!text.trim()) continue;
          const height = fragment.bottom - fragment.top;
          const baseline = fragment.top + (height - (metrics.ascent + metrics.descent)) / 2 + metrics.ascent - origin.top;
          const words = fragment.words && fragment.words.length > 1
            ? fragment.words.map((entry) => ({ text: normalizePdfVectorText(applyCssTextTransform(entry.text, style.textTransform)), x: entry.left - origin.left, w: entry.right - entry.left }))
            : undefined;
          texts.push({ kind: "text", text, x: fragment.left - origin.left, y: fragment.top - origin.top, w: fragment.right - fragment.left, h: height, baseline, sizePx, bold, italic, family, color: withOpacity(color, ownOpacity), words });
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        await visit(child as Element, ownOpacity);
      }
    }
    if (clipPushed) shapes.push({ kind: "clip-pop", y: 0, h: 0 });
  };

  await visit(root, 1);
  return [...shapes, ...texts];
}

function withOpacity(color: Rgba, opacity: number): Rgba {
  return [color[0], color[1], color[2], color[3] * opacity];
}

function dashOf(lineStyle: string): "solid" | "dashed" | "dotted" {
  return lineStyle === "dashed" ? "dashed" : lineStyle === "dotted" ? "dotted" : "solid";
}

function isFirstTableRow(cell: HTMLTableCellElement) {
  const row = cell.parentElement as HTMLTableRowElement | null;
  const table = cell.closest("table");
  if (!row || !table) return true;
  return table.rows[0] === row;
}

/* ------------------------------ Polices ------------------------------ */

const LIBERATION = "AcadeaLiberationSans";
let liberationFonts: Promise<{ regular: string; bold: string } | null> | null = null;

async function fetchBase64(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Police PDF introuvable : ${url}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

/** Liberation Sans (Regular et Bold), chargée seulement si un texte contient un signe hors des polices du lecteur PDF. */
function loadLiberationFonts() {
  liberationFonts ??= (async () => {
    try {
      // « new URL(..., import.meta.url) » : Vite embarque les deux fichiers dans la construction ;
      // esbuild (essais e2e) laisse l'expression telle quelle, et l'échec éventuel est rattrapé ci-dessous.
      const regularUrl = new URL("../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf", import.meta.url).href;
      const boldUrl = new URL("../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf", import.meta.url).href;
      const [regular, bold] = await Promise.all([fetchBase64(regularUrl), fetchBase64(boldUrl)]);
      return { regular, bold };
    } catch (error) {
      console.warn("Police Liberation Sans indisponible pour le PDF", error);
      liberationFonts = null;
      return null;
    }
  })();
  return liberationFonts;
}

/** Prépare les polices du document ; vrai si Liberation Sans est disponible pour les signes spéciaux. */
export async function preparePdfVectorFonts(doc: VectorPdfDoc, items: PdfVectorItem[]) {
  const needsUnicode = items.some((item) => item.kind === "text" && !isWinAnsiText(item.text));
  if (!needsUnicode) return false;
  const fonts = await loadLiberationFonts();
  if (!fonts) return false;
  if (!doc.getFontList()[LIBERATION]) {
    doc.addFileToVFS("AcadeaLiberationSans-Regular.ttf", fonts.regular);
    doc.addFont("AcadeaLiberationSans-Regular.ttf", LIBERATION, "normal", undefined, "Identity-H");
    doc.addFileToVFS("AcadeaLiberationSans-Bold.ttf", fonts.bold);
    doc.addFont("AcadeaLiberationSans-Bold.ttf", LIBERATION, "bold", undefined, "Identity-H");
  }
  return true;
}

/* ------------------------------ Dessin d'une tranche ------------------------------ */

const PT_PER_MM = 72 / 25.4;

function intersects(item: { y: number; h: number }, slice: PdfVectorSlice) {
  return item.y + item.h > slice.top && item.y < slice.bottom;
}

/**
 * Un texte appartient à la page qui contient son milieu : il est écrit en entier, jamais coupé.
 * (La découpe en pages évite déjà de passer au milieu d'une ligne.)
 */
export function textBelongsToSlice(item: { y: number; h: number }, slice: Pick<PdfVectorSlice, "top" | "bottom">) {
  const middle = item.y + item.h / 2;
  return middle >= slice.top && middle < slice.bottom;
}

const PLAIN_EQUIVALENTS: Record<string, string> = { "→": "->", "←": "<-", "⟶": "->", "↳": "-", "−": "-", "≥": ">=", "≤": "<=", "≠": "!=", "✓": "v", "✔": "v", "×": "x", "▪": "•", "◦": "•" };

/** Sans Liberation Sans (hors ligne, chargement impossible) : équivalent simple (→ devient ->), sinon « ? ». */
export function replaceUnknown(text: string) {
  return Array.from(text, (character) => PLAIN_EQUIVALENTS[character] ?? character).join("").replace(/[^\u0020-\u007e\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/gu, "?");
}

export type PdfVectorDrawOptions = {
  /** Image de contrôle (html2canvas) : sert seulement pour les graphiques SVG/canvas gardés en image. */
  raster?: { canvas: HTMLCanvasElement; pixelsPerCssPixel: number };
  unicodeFont: boolean;
};

export function drawPdfVectorSlice(doc: VectorPdfDoc, items: PdfVectorItem[], slice: PdfVectorSlice, options: PdfVectorDrawOptions) {
  const mmX = (value: number) => slice.x + value * slice.scale;
  const mmY = (value: number) => slice.y + (value - slice.top) * slice.scale;
  const opacityStates = new Map<number, unknown>();
  let currentOpacity = 1;
  const setOpacity = (alpha: number) => {
    const rounded = Math.round(Math.min(1, Math.max(0, alpha)) * 100) / 100;
    if (rounded === currentOpacity) return;
    let state = opacityStates.get(rounded);
    if (!state) {
      state = new doc.GState({ opacity: rounded, "stroke-opacity": rounded });
      opacityStates.set(rounded, state);
    }
    doc.setGState(state);
    currentOpacity = rounded;
  };

  // 1. Fonds, cadres, traits et images, limités à la tranche.
  doc.saveGraphicsState();
  doc.rect(0, slice.y, 10_000, (slice.bottom - slice.top) * slice.scale, null);
  doc.clip();
  doc.discardPath();
  let clipDepth = 0;
  for (const item of items) {
    if (item.kind === "text") continue;
    if (item.kind === "clip-pop") {
      if (clipDepth > 0) {
        doc.restoreGraphicsState();
        clipDepth -= 1;
        currentOpacity = -1;
        setOpacity(1);
      }
      continue;
    }
    if (item.kind === "clip-push") {
      doc.saveGraphicsState();
      const radius = item.radius * slice.scale;
      if (radius > 0) doc.roundedRect(mmX(item.x), mmY(item.y), item.w * slice.scale, item.h * slice.scale, radius, radius, null);
      else doc.rect(mmX(item.x), mmY(item.y), item.w * slice.scale, item.h * slice.scale, null);
      doc.clip();
      doc.discardPath();
      clipDepth += 1;
      continue;
    }
    if (!intersects(item, slice)) continue;
    if (item.kind === "fill") {
      setOpacity(item.color[3]);
      doc.setFillColor(item.color[0], item.color[1], item.color[2]);
      const radius = item.radius * slice.scale;
      if (radius > 0.05) doc.roundedRect(mmX(item.x), mmY(item.y), item.w * slice.scale, item.h * slice.scale, radius, radius, "F");
      else doc.rect(mmX(item.x), mmY(item.y), item.w * slice.scale, item.h * slice.scale, "F");
    } else if (item.kind === "stroke") {
      setOpacity(item.color[3]);
      doc.setDrawColor(item.color[0], item.color[1], item.color[2]);
      doc.setLineWidth(item.lineWidth * slice.scale);
      const unit = item.lineWidth * slice.scale;
      doc.setLineDashPattern(item.dash === "dashed" ? [unit * 3, unit * 3] : item.dash === "dotted" ? [unit, unit * 1.5] : [], 0);
      const radius = item.radius * slice.scale;
      if (radius > 0.05) doc.roundedRect(mmX(item.x), mmY(item.y), item.w * slice.scale, item.h * slice.scale, radius, radius, "S");
      else doc.rect(mmX(item.x), mmY(item.y), item.w * slice.scale, item.h * slice.scale, "S");
      doc.setLineDashPattern([], 0);
    } else if (item.kind === "line") {
      setOpacity(item.color[3]);
      doc.setDrawColor(item.color[0], item.color[1], item.color[2]);
      const unit = item.lineWidth * slice.scale;
      doc.setLineWidth(unit);
      doc.setLineDashPattern(item.dash === "dashed" ? [unit * 3, unit * 3] : [unit, unit * 1.5], 0);
      doc.line(mmX(item.x1), mmY(item.y1), mmX(item.x2), mmY(item.y2), "S");
      doc.setLineDashPattern([], 0);
    } else if (item.kind === "image") {
      setOpacity(1);
      doc.addImage(item.dataUrl, item.format, mmX(item.x), mmY(item.y), item.w * slice.scale, item.h * slice.scale, undefined, "FAST");
    } else if (item.kind === "raster" && options.raster) {
      setOpacity(1);
      const ratio = options.raster.pixelsPerCssPixel;
      const canvas = options.raster.canvas.ownerDocument.createElement("canvas");
      canvas.width = Math.max(1, Math.round(item.w * ratio));
      canvas.height = Math.max(1, Math.round(item.h * ratio));
      const context = canvas.getContext("2d");
      if (!context) continue;
      context.drawImage(options.raster.canvas, Math.round(item.x * ratio), Math.round(item.y * ratio), canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      doc.addImage(canvas.toDataURL("image/png"), "PNG", mmX(item.x), mmY(item.y), item.w * slice.scale, item.h * slice.scale, undefined, "FAST");
    }
  }
  while (clipDepth > 0) {
    doc.restoreGraphicsState();
    clipDepth -= 1;
  }
  doc.restoreGraphicsState();
  currentOpacity = 1;

  // 2. Le texte, par-dessus, jamais coupé.
  for (const item of items) {
    if (item.kind !== "text" || !textBelongsToSlice(item, slice)) continue;
    const unicode = !isWinAnsiText(item.text);
    const fontName = unicode && options.unicodeFont ? LIBERATION : item.family === "serif" ? "times" : item.family === "mono" ? "courier" : "helvetica";
    const fontStyle = fontName === LIBERATION ? (item.bold ? "bold" : "normal") : item.bold && item.italic ? "bolditalic" : item.bold ? "bold" : item.italic ? "italic" : "normal";
    const text = unicode && !options.unicodeFont ? replaceUnknown(item.text) : item.text;
    doc.setFont(fontName, fontStyle);
    doc.setFontSize(item.sizePx * slice.scale * PT_PER_MM);
    setOpacity(item.color[3]);
    doc.setTextColor(item.color[0], item.color[1], item.color[2]);
    const pieces = item.words?.length
      ? item.words.map((entry) => ({ text: unicode && !options.unicodeFont ? replaceUnknown(entry.text) : entry.text, x: entry.x, w: entry.w }))
      : [{ text, x: item.x, w: item.w }];
    for (const piece of pieces) {
      const natural = doc.getTextWidth(piece.text);
      const target = piece.w * slice.scale;
      // Même largeur que dans la page HTML : le texte ne déborde jamais de sa case, même si la police diffère un peu.
      const ratio = natural > 0 && target > 0 ? target / natural : 1;
      const horizontalScale = Number.isFinite(ratio) && ratio > 0.5 && ratio < 1.6 ? ratio : 1;
      // Toujours donner l'étirement : jsPDF garde sinon celui du texte précédent (« Tz » reste actif).
      doc.text(piece.text, mmX(piece.x), mmY(item.baseline), { baseline: "alphabetic", horizontalScale: Math.abs(horizontalScale - 1) > 0.003 ? horizontalScale : 1 });
    }
  }
  setOpacity(1);
}
