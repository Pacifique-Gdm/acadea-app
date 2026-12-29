// Gain 3 « Alléger Acadéa » (23/12/2026) : jsPDF (≈ 120 Ko compressés) n'est plus chargé au démarrage de
// l'application, seulement au moment de fabriquer un PDF. Le moteur et le contenu des PDF ne changent pas.
import type jsPDF from "jspdf";
import type { Expense, Payment, School, SchoolYear, Student } from "../types";
import { formatRecordedOperation } from "./operationCurrency";
import { formatCurrencyMoney, type SchoolCurrency } from "./currency";
import { expenseCategoryLabel } from "./expenseCategory";
import { formatDateAtHour } from "./roleLabels";
import { getPdfLayout, resolvePdfFont, type PdfGenerationSettings } from "./pdfSettings";
import { loadSchoolLogo } from "../services/schoolLogo";
import { ACADEA_SPLASH_A_SVG } from "../components/ui/acadeaWordmark";
import { followBar } from "../components/ui/buttonBarScroll";
import { recordedDateTime } from "./recordedTime";
import { pdfVectorTextActive, collectPdfVectorItems, drawPdfVectorSlice, materializePdfPseudoElements, preparePdfVectorFonts, type VectorPdfDoc } from "./pdfVectorText";

type PdfDoc = InstanceType<typeof jsPDF>;

export type PdfTableColumn<T> = {
  header: string;
  render: (item: T, index: number) => string | number;
  align?: "left" | "right" | "center";
  /** Part fixe de la largeur ; utilisée seulement si toutes les colonnes en ont une. */
  weight?: number;
};

export type PdfMetric = {
  label: string;
  value: string | number;
  className?: string;
};

type AcadPdfOptions = {
  filename: string;
  title: string;
  school: School;
  year?: SchoolYear;
  subtitle?: string;
  studentCount?: number;
  generatedAt?: Date;
  /** Date de génération déjà écrite (ex. « 01/12/2026 à 18 h 54 ») ; sinon la date complète habituelle. */
  generatedAtLabel?: string;
  showGeneratedAt?: boolean;
  showDocumentTitle?: boolean;
  centerDocumentTitle?: boolean;
  pdfSettings?: Partial<PdfGenerationSettings>;
  sections: string[];
  copyLabels?: readonly [string, string];
  singlePageFit?: boolean;
  orientation?: "portrait" | "landscape";
  throwOnError?: boolean;
  paginateConsolidatedGrades?: boolean;
  /** Texte dessiné à sa vraie hauteur : d'office pour tous les PDF (8/12/2026). Voir withExactPdfTextBaseline. */
  exactTextBaseline?: boolean;
  /**
   * PDF en vrai texte (22/12/2026) : le texte est écrit en texte (cherchable, copiable), les cadres en traits.
   * Même mise en page et même découpe en pages qu'avant. Faux = ancienne photo de la page.
   */
  vectorText?: boolean;
};

function formatStudentClassName(student: Pick<Student, "className" | "option">) {
  const isSecondary = student.className.includes("Humanité");
  const option = student.option?.trim();
  if (!isSecondary || !option) return student.className;
  const classLabel = student.className.replace(/\s+Humanit[ée]s?$/i, "").trim();
  return `${classLabel || student.className} ${option}`;
}

/** Lot Accueil (5/12/2026) : même format que partout, signe de la monnaie après le nombre (« 12,00 $ », « 12 000,00 FC »). */
export function money(value: number, currency: SchoolCurrency = "USD") {
  return formatCurrencyMoney(value, currency);
}

export function formatPdfDate(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return date.toLocaleDateString("fr-FR");
}

export function escapePdfHtml(value: string | number | undefined | null) {
  return String(value ?? "")
    .normalize("NFC")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function pdfInfoGrid(rows: PdfMetric[], options: { className?: string; columns?: number } = {}) {
  const columns = options.columns ? Math.max(1, Math.floor(options.columns)) : undefined;
  return `
    <div class="info-grid${options.className ? ` ${escapePdfHtml(options.className)}` : ""}"${columns ? ` style="grid-template-columns:repeat(${columns},minmax(0,1fr))"` : ""}>
      ${rows
        .map(
          (row) => `
            <div class="info-box${row.className ? ` ${escapePdfHtml(row.className)}` : ""}">
              <span>${escapePdfHtml(row.label)}</span>
              <strong>${escapePdfHtml(row.value)}</strong>
            </div>
          `,
        )
        .join("")}
    </div>
  `;
}

/** Valeur courte gardée sur une ligne en mise en page « fitContent » (matricule, sexe, classe, date). */
const PDF_FIT_NOWRAP_MAX = 18;
const PDF_FIT_NAME_MAX = 26;

export function pdfTable<T>(columns: PdfTableColumn<T>[], rows: T[], emptyLabel: string, options: {
  footerHtml?: string;
  /** Classe CSS d'une ligne (ex. heure réservée de l'horaire). */ rowClass?: (row: T) => string;
  /**
   * Mise en page des listes (22/12/2026) : largeur des colonnes selon le contenu, aucun mot coupé au milieu
   * (en-têtes, matricules), valeurs courtes sur une ligne. Réservée pour l'instant aux PDF SANS argent
   * (verrouillé par src/utils/pdfTableFit.test.ts) en attendant le oui de Pacifique pour les PDF d'argent.
   */
  fitContent?: boolean;
} = {}) {
  const renderedRows = rows.map((row, rowIndex) => columns.map((column) => column.render(row, rowIndex)));
  const fit = options.fitContent === true;
  const fixedWeights = columns.length > 0 && columns.every((column) => (column.weight ?? 0) > 0);
  const columnWidths = fit && !fixedWeights ? [] : buildPdfColumnWidths(columns, renderedRows);
  const density = columns.length >= 8 ? "pdf-table--dense" : columns.length >= 6 ? "pdf-table--wide" : "pdf-table--standard";
  const cellHtml = (value: string | number) => fit ? pdfBreakableEmailHtml(String(value)) ?? pdfHyphenatedWordsHtml(String(value)) : escapePdfHtml(value);
  // Nombre, montant ou téléphone (« 450 000,50 FC », « +243 99 000 11 22 ») : jamais coupé, même pour un tableau large.
  const keepLine = (value: string | number) => fit && String(value).length <= 26 && /^[+\u2212-]?[\d\s\u00a0\u202f.,/:]+\s?(?:\$|FC|USD|CDF|%)?$/.test(String(value).trim()) ? " pdf-keepline" : "";
  // Valeur courte, ou nom de personne (sans virgule ni chiffre, 26 signes au plus) : sur une ligne tant que le tableau tient dans la marge.
  const nowrap = (value: string | number) => {
    const text = String(value);
    if (!fit || text.includes("\n")) return "";
    return text.length <= PDF_FIT_NOWRAP_MAX || (text.length <= PDF_FIT_NAME_MAX && !/[,;\d]/.test(text)) ? " pdf-nowrap" : "";
  };

  return `
    <table class="${density}${fit ? " pdf-table--fit" : ""}">
      ${columnWidths.length ? `<colgroup>
        ${columnWidths.map((width) => `<col style="width:${width}%" />`).join("")}
      </colgroup>` : ""}
      <thead>
        <tr>
          ${columns.map((column) => `<th class="${column.align ? `align-${column.align}` : ""}"><span class="cell-inner">${escapePdfHtml(column.header)}</span></th>`).join("")}
        </tr>
      </thead>
      <tbody>
        ${
          renderedRows.length
            ? renderedRows
                .map(
                  (row, rowIndex) => `
                    <tr${options.rowClass?.(rows[rowIndex]) ? ` class="${options.rowClass(rows[rowIndex])}"` : ""}>
                      ${columns
                        .map((column, columnIndex) => `<td class="${column.align ? `align-${column.align}` : ""}${nowrap(row[columnIndex])}${keepLine(row[columnIndex])}"><span class="cell-inner">${cellHtml(row[columnIndex])}</span></td>`)
                        .join("")}
                    </tr>
                  `,
                )
                .join("")
            : `<tr><td colspan="${columns.length}" class="empty-cell"><span class="cell-inner">${escapePdfHtml(emptyLabel)}</span></td></tr>`
        }
      </tbody>
      ${options.footerHtml ? `<tfoot>${options.footerHtml}</tfoot>` : ""}
    </table>
  `;
}

/** Adresse e-mail : morceaux insécables, coupure permise seulement après « @ » ou avant un point (22/12/2026). */
function pdfBreakableEmailHtml(value: string) {
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value)) return undefined;
  const parts = value.replace("@", "@\u0000").replace(/\./g, "\u0000.").split("\u0000").filter(Boolean);
  return parts.map((part) => `<span class="pdf-email-part">${escapePdfHtml(part)}</span>`).join("<wbr>");
}

/** Mot composé (« Ange-Désiré », « Kabeya-Ilunga ») gardé en un seul morceau : retour à la ligne seulement entre les mots (22/12/2026). */
function pdfHyphenatedWordsHtml(value: string) {
  if (!/\p{L}-\p{L}/u.test(value)) return escapePdfHtml(value);
  // Un seul morceau pour toute la cellule (la cellule range ses morceaux sans espace entre eux), le mot composé insécable dedans.
  return `<span>${value.split(/(\s+)/).map((part) => /\p{L}-\p{L}/u.test(part) ? `<span class="pdf-email-part">${escapePdfHtml(part)}</span>` : escapePdfHtml(part)).join("")}</span>`;
}

function buildPdfColumnWidths<T>(columns: PdfTableColumn<T>[], renderedRows: Array<Array<string | number>>) {
  if (columns.length === 0) return [];
  if (columns.every((column) => (column.weight ?? 0) > 0)) {
    const fixedTotal = columns.reduce((sum, column) => sum + (column.weight ?? 0), 0);
    return columns.map((column) => Number((((column.weight ?? 0) / fixedTotal) * 100).toFixed(2)));
  }

  const weights = columns.map((column, columnIndex) => {
    const headerWeight = column.header.length * 1.25;
    const contentWeight = renderedRows.reduce((max, row) => {
      const value = String(row[columnIndex] ?? "");
      return Math.max(max, Math.min(value.length, 42));
    }, 0);
    const alignWeight = column.align === "right" || column.align === "center" ? 8 : 0;

    return Math.max(10, headerWeight, contentWeight, alignWeight);
  });
  const total = weights.reduce((sum, value) => sum + value, 0) || columns.length;
  const minimumWidth = columns.length >= 8 ? 8 : columns.length >= 6 ? 10 : 12;

  const rawWidths = weights.map((weight) => (weight / total) * 100);
  const adjustedWidths = rawWidths.map((width) => Math.max(minimumWidth, width));
  const adjustedTotal = adjustedWidths.reduce((sum, width) => sum + width, 0) || 100;

  return adjustedWidths.map((width) => Number(((width / adjustedTotal) * 100).toFixed(2)));
}

export function pdfSection(title: string, bodyHtml: string, options: { pageBreakBefore?: boolean; className?: string } = {}) {
  return `
    ${options.pageBreakBefore ? '<div class="pdf-page-break" aria-hidden="true"></div>' : ""}
    <section class="pdf-section${options.className ? ` ${escapePdfHtml(options.className)}` : ""}">
      <h2>${escapePdfHtml(title)}</h2>
      ${bodyHtml}
    </section>
  `;
}

export async function renderAcadPdfPreview({ filename, title, school, year, subtitle, studentCount, generatedAt = new Date(), generatedAtLabel, showGeneratedAt = true, showDocumentTitle = true, centerDocumentTitle = false, pdfSettings, sections, copyLabels, singlePageFit = false, orientation = "portrait", throwOnError = false, paginateConsolidatedGrades = false, exactTextBaseline = true, vectorText = false }: AcadPdfOptions) {
  const vector = pdfVectorTextActive(vectorText);
  const profileEnabled = import.meta.env.DEV || ["staging", "preview"].includes(import.meta.env.VITE_APP_ENV ?? "");
  const profileStart = performance.now();
  const layout = getPdfLayout(pdfSettings, orientation);
  // Le moteur est demandé tout de suite (en parallèle) ; la fenêtre de chargement s'ouvre sans l'attendre.
  const engine = import("jspdf");
  const viewer = openPdfViewerShell({ filename, title });
  // Toute la fabrication est protégée : une erreur, même avant le dessin des pages, remplace le chargement par un
  // message clair, jamais un chargement sans fin. Le code de fabrication et son ordre ne changent pas.
  const element = document.createElement("div");
  try {
    const { default: JsPdf } = await engine;
    const doc = new JsPdf({ unit: "mm", format: layout.jsPdfFormat, orientation, compress: true });
    // Lot Accueil (5/12/2026) : le PDF porte son vrai nom (affiché par le lecteur de PDF) au lieu d'un code.
    doc.setProperties({ title: filename.replace(/\.pdf$/i, "") });
    doc.viewerPreferences({ DisplayDocTitle: true });
    const engineReadyAt = performance.now();
    const logoDataUrl = await loadLogoDataUrl(await loadSchoolLogo(school));
    const resourcesReadyAt = performance.now();
    element.className = "acadea-pdf";
    const htmlOptions = { title, school, year, subtitle, studentCount, generatedAt, generatedAtLabel, showGeneratedAt, logoDataUrl, showDocumentTitle, centerDocumentTitle, sections, pdfSettings: layout.settings, renderWidth: layout.windowWidth };
    element.innerHTML = copyLabels
      ? buildTwoCopyPdfHtml({ ...htmlOptions, copyLabels, renderHeight: layout.contentHeight * (layout.windowWidth / layout.contentWidth) })
      : buildPdfHtml(htmlOptions);
    if (!element.textContent?.trim()) {
      showPdfError(viewer, "Le document PDF ne contient aucune donnée à afficher.");
      if (throwOnError) throw new Error("Le document PDF ne contient aucune donnée à afficher.");
      return;
    }
    element.style.position = "absolute";
    element.style.left = "0";
    element.style.top = "0";
    element.style.zIndex = "-1";
    element.style.pointerEvents = "none";
    document.body.appendChild(element);
    await waitForPdfFonts(element);
    if (copyLabels) fitTwoCopyPdfContent(element);
    relaxOverflowingFitTables(element);
    applyPdfPageBreakSpacers(element, layout.contentHeight, layout.windowWidth / layout.contentWidth);
    if (paginateConsolidatedGrades) paginateConsolidatedGradeTables(element, layout.contentHeight * layout.windowWidth / layout.contentWidth);
    const repeatedTableHeaders = !singlePageFit && !paginateConsolidatedGrades
      ? paginateStandardPdfTables(element, layout.contentHeight * layout.windowWidth / layout.contentWidth)
      : false;
    if (vector) materializePdfPseudoElements(element);
    const contentReadyAt = performance.now();
    const render = () => singlePageFit
      ? renderPdfCanvasSinglePage(doc, element, layout, vector)
      : renderPdfCanvasPages(doc, element, layout, paginateConsolidatedGrades || repeatedTableHeaders, vector);
    await (exactTextBaseline ? withExactPdfTextBaseline(render) : render());
    if (!copyLabels) addPdfFooters(doc, generatedAtLabel ?? formatDateAtHour(generatedAt), showGeneratedAt);
    const blob = doc.output("blob") as Blob;
    const blobReadyAt = performance.now();
    const url = URL.createObjectURL(blob);
    showPdfInViewer({ viewer, url, filename, title });
    if (profileEnabled) console.info("[Acadéa PDF performance]", {
      document: title,
      engineMs: Math.round(engineReadyAt - profileStart),
      resourcesMs: Math.round(resourcesReadyAt - engineReadyAt),
      contentAndFontsMs: Math.round(contentReadyAt - resourcesReadyAt),
      renderAndBlobMs: Math.round(blobReadyAt - contentReadyAt),
      totalMs: Math.round(performance.now() - profileStart),
    });
  } catch (error) {
    console.error("Erreur de génération PDF Acadéa", error);
    if (!viewer.loading?.hasAttribute("data-pdf-error")) showPdfError(viewer, "La génération du PDF a échoué.");
    if (throwOnError) throw error;
  } finally {
    element.remove();
  }
}

/**
 * Chaque exemplaire occupe une demi-page fixe : si un texte long (description
 * du paiement) pousse la signature sous le pied de page, on réduit pas à pas
 * la taille de ce texte pour que tout tienne sur l'unique page.
 */
export function fitTwoCopyPdfContent(element: HTMLElement, minimumFontPx = 5) {
  for (const copy of Array.from(element.querySelectorAll<HTMLElement>(".pdf-copy"))) {
    const content = copy.querySelector<HTMLElement>(".pdf-copy-content");
    const footer = copy.querySelector<HTMLElement>(".pdf-copy-footer");
    const shrinkable = Array.from(copy.querySelectorAll<HTMLElement>(".receipt-description strong"));
    if (!content || !footer || !shrinkable.length) continue;
    const overflows = () => {
      const last = content.lastElementChild as HTMLElement | null;
      const contentBottom = last ? last.getBoundingClientRect().bottom : content.getBoundingClientRect().bottom;
      return contentBottom > footer.getBoundingClientRect().top - 2;
    };
    let size = parseFloat(getComputedStyle(shrinkable[0]).fontSize) || 8.5;
    while (overflows() && size > minimumFontPx) {
      size = Math.max(minimumFontPx, size - 0.5);
      for (const node of shrinkable) {
        node.style.fontSize = `${size}px`;
        node.style.lineHeight = "1.15";
      }
    }
  }
}

async function renderPdfCanvasSinglePage(doc: PdfDoc, element: HTMLElement, layout: ReturnType<typeof getPdfLayout>, vector = false) {
  const { default: html2canvas } = await import("html2canvas");
  const source = await html2canvas(element, { scale: pdfRasterScale(layout.windowWidth, element.scrollHeight), useCORS: true, backgroundColor: "#ffffff", logging: false, windowWidth: layout.windowWidth });
  const maximumHeight = layout.contentHeight;
  const naturalHeight = source.height / source.width * layout.contentWidth;
  const renderedHeight = Math.min(maximumHeight, naturalHeight);
  const renderedWidth = naturalHeight > maximumHeight ? source.width / source.height * maximumHeight : layout.contentWidth;
  const x = layout.margins.left + (layout.contentWidth - renderedWidth) / 2;
  if (vector) {
    // Vrai texte : la même page, à la même taille et à la même place que l'ancienne image.
    const widthCss = Math.max(1, element.getBoundingClientRect().width);
    const pixelsPerCssPixel = source.width / widthCss;
    const items = await collectPdfVectorItems(element);
    const unicodeFont = await preparePdfVectorFonts(doc as unknown as VectorPdfDoc, items);
    drawPdfVectorSlice(doc as unknown as VectorPdfDoc, items, { top: 0, bottom: source.height / pixelsPerCssPixel, scale: renderedWidth / (source.width / pixelsPerCssPixel), x, y: layout.margins.top }, { raster: { canvas: source, pixelsPerCssPixel }, unicodeFont });
    return;
  }
  doc.addImage(source.toDataURL("image/png"), "PNG", x, layout.margins.top, renderedWidth, renderedHeight, undefined, "FAST");
}

/**
 * html2canvas place le texte grâce à une image invisible de 1 px posée sur la ligne d'un mot témoin.
 * Le style général de l'application affiche les images en bloc : l'image passait à la ligne suivante,
 * et tout le texte du PDF était dessiné trop bas. Le temps du dessin, cette seule image reste sur la ligne.
 */
export async function withExactPdfTextBaseline<T>(render: () => Promise<T>) {
  const style = document.createElement("style");
  style.textContent = 'body > div > img[width="1"][height="1"] { display: inline !important; }';
  document.head.appendChild(style);
  try {
    return await render();
  } finally {
    style.remove();
  }
}

async function waitForPdfFonts(element: HTMLElement) {
  if (!document.fonts) return;
  await document.fonts.ready;
  const computedStyle = getComputedStyle(element);
  await document.fonts.load(`${computedStyle.fontSize} ${computedStyle.fontFamily}`);
}

async function renderPdfCanvasPages(doc: PdfDoc, element: HTMLElement, layout: ReturnType<typeof getPdfLayout>, fixedPageBoundaries = false, vector = false) {
  const { default: html2canvas } = await import("html2canvas");
  const renderScale = pdfRasterScale(layout.windowWidth, element.scrollHeight);
  const source = await html2canvas(element, {
    scale: renderScale,
    useCORS: true,
    backgroundColor: "#ffffff",
    logging: false,
    windowWidth: layout.windowWidth,
  });
  const sourceContext = source.getContext("2d");
  if (!sourceContext) throw new Error("Canvas PDF source indisponible.");
  const elementRect = element.getBoundingClientRect();
  const sourcePixelsPerCssPixel = source.width / Math.max(1, elementRect.width);
  const sourcePixelsPerMillimeter = source.width / layout.contentWidth;
  const pageHeightPx = Math.round(layout.contentHeight * sourcePixelsPerMillimeter);
  const protectedRanges = collectPdfProtectedRanges(element, sourcePixelsPerCssPixel, pageHeightPx);
  const sourceContentEnd = findPdfContentEnd(sourceContext, source.width, source.height, fixedPageBoundaries ? 0 : Math.ceil(12 * sourcePixelsPerCssPixel));
  const textLines = collectPdfTextLines(element, sourcePixelsPerCssPixel);
  const maximumCarry = Math.round(PDF_LINE_CARRY_MAX_MM * sourcePixelsPerMillimeter);
  // Vrai texte : la page est lue une seule fois ; l'image ci-dessus sert seulement à choisir où couper les pages.
  const vectorItems = vector ? await collectPdfVectorItems(element) : [];
  const unicodeFont = vector ? await preparePdfVectorFonts(doc as unknown as VectorPdfDoc, vectorItems) : false;
  const millimetersPerCssPixel = layout.contentWidth / (source.width / sourcePixelsPerCssPixel);
  let sourceY = 0;
  let pageIndex = 0;

  while (sourceY < sourceContentEnd) {
    // Plus rien à dessiner jusqu'à la fin : pas de dernière page vide. « Page X / Y » est compté ensuite (addPdfFooters).
    if (pageIndex > 0 && isPdfAreaBlank(sourceContext, source.width, sourceY, sourceContentEnd)) break;
    if (pageIndex > 0) doc.addPage();
    // Limites fixes : toujours un multiple de la hauteur de page, même si une ligne a été reportée sur cette page.
    const proposedEnd = Math.min(fixedPageBoundaries ? (pageIndex + 1) * pageHeightPx : sourceY + pageHeightPx, sourceContentEnd);
    const protectedEnd = fixedPageBoundaries ? proposedEnd : avoidProtectedPdfRangeCut(sourceY, proposedEnd, pageHeightPx, protectedRanges);
    const proposedCut = !fixedPageBoundaries && protectedEnd < sourceContentEnd
      ? findPdfWhitespaceCut(sourceContext, source.width, sourceY, protectedEnd, pageHeightPx)
      : protectedEnd;
    const sliceEnd = proposedCut < sourceContentEnd
      ? keepPdfTextLinesWhole(proposedCut, Math.max(sourceY + 1, proposedCut - maximumCarry), textLines, (line, y) => isPdfTextLineCut(sourceContext, line, y))
      : proposedCut;
    const sliceHeight = Math.max(1, sliceEnd - sourceY);
    if (vector) {
      const renderedHeightMm = sliceHeight / pageHeightPx * layout.contentHeight;
      const carriedHeightMm = Math.max(0, renderedHeightMm - layout.contentHeight);
      drawPdfVectorSlice(doc as unknown as VectorPdfDoc, vectorItems, {
        top: sourceY / sourcePixelsPerCssPixel,
        bottom: sliceEnd / sourcePixelsPerCssPixel,
        scale: millimetersPerCssPixel,
        x: layout.margins.left,
        y: layout.margins.top - carriedHeightMm,
      }, { raster: { canvas: source, pixelsPerCssPixel: sourcePixelsPerCssPixel }, unicodeFont });
      sourceY = sliceEnd;
      pageIndex += 1;
      continue;
    }
    const pageCanvas = document.createElement("canvas");
    pageCanvas.width = source.width;
    pageCanvas.height = sliceHeight;
    const context = pageCanvas.getContext("2d");
    if (!context) throw new Error("Canvas PDF indisponible.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    context.drawImage(source, 0, sourceY, source.width, sliceHeight, 0, 0, source.width, sliceHeight);
    const renderedHeightMm = sliceHeight / pageHeightPx * layout.contentHeight;
    // Page déjà pleine qui reçoit une ligne reportée : cette ligne va dans la marge du haut, rien ne descend vers le bas de page.
    const carriedHeightMm = Math.max(0, renderedHeightMm - layout.contentHeight);
    doc.addImage(pageCanvas.toDataURL("image/png"), "PNG", layout.margins.left, layout.margins.top - carriedHeightMm, layout.contentWidth, renderedHeightMm, undefined, "FAST");
    sourceY = sliceEnd;
    pageIndex += 1;
  }
}

/** Aim for print-sharp raster text without multiplying the memory cost of long exports. */
export function pdfRasterScale(widthCssPx: number, heightCssPx: number) {
  const maximumPixels = 36_000_000;
  const estimatedArea = Math.max(1, widthCssPx * heightCssPx);
  return Math.max(2, Math.min(3, Math.floor(Math.sqrt(maximumPixels / estimatedArea) * 10) / 10));
}

export function findPdfContentEnd(context: CanvasRenderingContext2D, width: number, height: number, bottomBleedPx: number) {
  const sampleStep = Math.max(1, Math.floor(width / 500));
  for (let y = height - 1; y >= 0; y -= 1) {
    const pixels = context.getImageData(0, y, width, 1).data;
    for (let x = 0; x < width; x += sampleStep) {
      const index = x * 4;
      if (pixels[index + 3] > 0 && (pixels[index] < 250 || pixels[index + 1] < 250 || pixels[index + 2] < 250)) {
        return Math.min(height, y + 1 + bottomBleedPx);
      }
    }
  }
  return Math.min(height, Math.max(1, bottomBleedPx));
}

/**
 * Vrai seulement si TOUS les points sont blanc pur, du haut au bas de la zone : un filet fin, une signature, un total
 * ou un texte très clair suffit à garder la page.
 */
export function isPdfAreaBlank(context: CanvasRenderingContext2D, width: number, startY: number, endY: number) {
  // Du bas vers le haut : le dernier trait du document est en bas, la réponse est immédiate s'il reste du contenu.
  for (let y = endY - 1; y >= startY; y -= 1) {
    const pixels = context.getImageData(0, y, width, 1).data;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index + 3] > 0 && (pixels[index] < 255 || pixels[index + 1] < 255 || pixels[index + 2] < 255)) return false;
    }
  }
  return true;
}

/** Hauteur maximale reportée à la page suivante ; la marge du haut fait 14 mm. */
const PDF_LINE_CARRY_MAX_MM = 8;

export type PdfTextLine = { start: number; end: number; left: number; right: number };

/** Lignes de texte hors tableau (les lignes de tableau ont déjà leur propre protection), en points de l'image. */
function collectPdfTextLines(element: HTMLElement, renderScale: number): PdfTextLine[] {
  const root = element.getBoundingClientRect();
  const lines: PdfTextLine[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim() || node.parentElement?.closest("table, style")) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width < 1) continue;
      lines.push({
        // 1 px sous le haut de la ligne, toujours au-dessus des lettres : le filet du tableau juste avant reste avec son tableau.
        start: Math.round((rect.top - root.top + 1) * renderScale),
        // html2canvas dessine encore environ 1 px trop bas.
        end: Math.ceil((rect.bottom - root.top + 2) * renderScale),
        left: Math.max(0, Math.floor((rect.left - root.left) * renderScale)),
        right: Math.ceil((rect.right - root.left) * renderScale),
      });
    }
  }
  return lines;
}

/** Vrai si des lettres de la ligne sont dessinées juste au-dessus ET juste au-dessous de la coupe. */
export function isPdfTextLineCut(context: CanvasRenderingContext2D, line: PdfTextLine, y: number) {
  return [y - 1, y].every((row) => {
    const pixels = context.getImageData(line.left, row, Math.max(1, line.right - line.left), 1).data;
    let darkest = 255;
    let lightest = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const light = (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3;
      if (light < darkest) darkest = light;
      if (light > lightest) lightest = light;
    }
    return lightest - darkest > 24;
  });
}

/**
 * Une ligne coupée par le changement de page passe entière à la page suivante : la coupe remonte au-dessus d'elle.
 * La coupe ne fait que remonter, donc la recherche finit toujours ; si elle dépassait `minimumCut`, elle ne bouge pas.
 */
export function keepPdfTextLinesWhole(cut: number, minimumCut: number, lines: PdfTextLine[], isCut: (line: PdfTextLine, y: number) => boolean) {
  let result = cut;
  for (;;) {
    const crossing = lines.filter((line) => line.start < result && line.end > result && isCut(line, result));
    if (!crossing.length) return result;
    result = Math.min(...crossing.map((line) => line.start));
    if (result < minimumCut) return cut;
  }
}

type PdfProtectedRange = { start: number; end: number };

function collectPdfProtectedRanges(element: HTMLElement, renderScale: number, pageHeightPx: number): PdfProtectedRange[] {
  const rootTop = element.getBoundingClientRect().top;
  const selectors = [
    "tr",
    ".info-box",
    ".outgoing-correspondence-content",
    ".outgoing-correspondence-paragraph",
    ".outgoing-signature-row",
    ".report-section",
    // Dashboard : un titre et son contenu restent sur la même page.
    ".pdf-keep-together",
    ".report-signatures-block",
    ".personnel-identification",
    ".personnel-line",
    ".personnel-signatures",
  ].join(",");
  const blocks = Array.from(element.querySelectorAll<HTMLElement>(selectors), (node) => [node, node] as const);
  // Accueil : un titre ne reste jamais seul en bas de page, sans la première ligne de son tableau.
  const titles = Array.from(element.querySelectorAll<HTMLTableElement>(".dashboard-pdf > h2 + table"))
    .flatMap((table) => table.tBodies[0]?.rows[0] ? [[table.previousElementSibling as HTMLElement, table.tBodies[0].rows[0]] as const] : []);
  return [...blocks, ...titles].flatMap(([first, last]) => {
    const start = Math.max(0, Math.floor((first.getBoundingClientRect().top - rootTop) * renderScale));
    const end = Math.max(start, Math.ceil((last.getBoundingClientRect().bottom - rootTop) * renderScale));
    return end - start > 2 && end - start < pageHeightPx ? [{ start, end }] : [];
  }).sort((a, b) => a.start - b.start);
}

export function avoidProtectedPdfRangeCut(sourceY: number, proposedEnd: number, pageHeightPx: number, ranges: PdfProtectedRange[]) {
  const minimumUsefulSlice = Math.round(pageHeightPx * 0.35);
  const crossingRange = ranges.find((range) => range.start < proposedEnd && range.end > proposedEnd && range.start > sourceY);
  if (!crossingRange || crossingRange.start - sourceY < minimumUsefulSlice) return proposedEnd;
  return crossingRange.start;
}

function findPdfWhitespaceCut(context: CanvasRenderingContext2D, width: number, sourceY: number, proposedEnd: number, pageHeightPx: number) {
  const minimumEnd = Math.max(sourceY + Math.round(pageHeightPx * 0.75), proposedEnd - 120);
  const sampleStep = Math.max(1, Math.floor(width / 500));
  let consecutiveClearRows = 0;
  for (let y = proposedEnd - 1; y >= minimumEnd; y -= 1) {
    const pixels = context.getImageData(0, y, width, 1).data;
    let inkSamples = 0;
    let samples = 0;
    for (let x = 0; x < width; x += sampleStep) {
      const index = x * 4;
      samples += 1;
      if (pixels[index + 3] > 0 && (pixels[index] < 242 || pixels[index + 1] < 242 || pixels[index + 2] < 242)) inkSamples += 1;
    }
    if (inkSamples / Math.max(1, samples) <= 0.005) {
      consecutiveClearRows += 1;
      if (consecutiveClearRows >= 3) return y + consecutiveClearRows;
    } else {
      consecutiveClearRows = 0;
    }
  }
  return proposedEnd;
}

function applyPdfPageBreakSpacers(element: HTMLElement, contentHeightMm: number, pixelsPerMillimeter: number) {
  const pageBreaks = Array.from(element.querySelectorAll<HTMLElement>(".pdf-page-break"));
  if (pageBreaks.length === 0) return;

  const pageHeightPx = pixelsPerMillimeter * contentHeightMm;
  for (const pageBreak of pageBreaks) {
    const offsetInPage = pageBreak.offsetTop % pageHeightPx;
    const spacerHeight = pdfPageBreakSpacerHeight(offsetInPage, pageHeightPx);
    pageBreak.style.height = `${spacerHeight}px`;
  }
}

export function pdfPageBreakSpacerHeight(offset: number, pageHeight: number) {
  const withinPage = ((offset % pageHeight) + pageHeight) % pageHeight;
  return withinPage < 0.5 || pageHeight - withinPage < 0.5 ? 0 : pageHeight - withinPage;
}

/** The HTML-to-canvas PDF path does not honor CSS table-header-group on later
 * canvas slices. Split long grade tables at actual rendered row boundaries and
 * clone their header and class label before rasterization. Other PDFs are untouched.
 */
export function paginateConsolidatedGradeTables(element: HTMLElement, pageHeightPx: number) {
  const top = () => element.getBoundingClientRect().top;
  const y = (node: Element) => node.getBoundingClientRect().top - top();
  const bottom = (node: Element) => node.getBoundingClientRect().bottom - top();
  const insertPageBreak = (node: Element) => {
    const spacer = document.createElement("div");
    spacer.className = "pdf-page-break";
    spacer.setAttribute("aria-hidden", "true");
    node.before(spacer);
    spacer.style.height = `${pdfPageBreakSpacerHeight(y(spacer), pageHeightPx)}px`;
  };
  for (const gradeClass of Array.from(element.querySelectorAll<HTMLElement>(".consolidated-grade-class"))) {
    const classBreak = gradeClass.previousElementSibling;
    if (classBreak?.classList.contains("pdf-page-break")) {
      (classBreak as HTMLElement).style.height = "0px";
      (classBreak as HTMLElement).style.height = `${pdfPageBreakSpacerHeight(y(classBreak), pageHeightPx)}px`;
    }
  for (const table of Array.from(gradeClass.querySelectorAll<HTMLTableElement>("table"))) {
    const rows = Array.from(table.tBodies[0]?.rows ?? []);
    const section = table.closest("section");
    const sectionBreak = section?.previousElementSibling;
    if (sectionBreak?.classList.contains("pdf-page-break")) {
      (sectionBreak as HTMLElement).style.height = "0px";
      (sectionBreak as HTMLElement).style.height = `${pdfPageBreakSpacerHeight(y(sectionBreak), pageHeightPx)}px`;
    }
    if (section && rows[0] && Math.floor((y(section) + 0.5) / pageHeightPx) !== Math.floor((bottom(rows[0]) - 0.5) / pageHeightPx)) {
      if (sectionBreak?.classList.contains("pdf-page-break")) throw new Error("Le titre et la première ligne de cotation ne tiennent pas sur une page PDF.");
      insertPageBreak(section);
      if (Math.floor((y(section) + 0.5) / pageHeightPx) !== Math.floor((bottom(rows[0]) - 0.5) / pageHeightPx)) {
        throw new Error("Le titre et la première ligne de cotation ne tiennent pas sur une page PDF.");
      }
    }
    const classLabel = gradeClass.dataset.className ?? "";
    const courseLabel = section?.querySelector("h2")?.textContent ?? "Tableau de cotes";
    const continuationText = [gradeClass.dataset.schoolName, gradeClass.dataset.yearName, classLabel, `${courseLabel} (suite)`].filter(Boolean).join(" · ");
    let currentTable = table;
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const rowTop = y(row);
      const pageEnd = (Math.floor((rowTop + 0.5) / pageHeightPx) + 1) * pageHeightPx;
      if (bottom(row) <= pageEnd + 0.5) continue;
      if (bottom(row) - rowTop >= pageHeightPx) throw new Error("Une ligne du tableau de cotes est trop haute pour une page PDF.");
      if (row === currentTable.tBodies[0].rows[0] && currentTable === table) {
        if (!section) throw new Error("Section de cotes introuvable.");
        if (section.previousElementSibling?.classList.contains("pdf-page-break")) throw new Error("Le titre et la première ligne de cotation ne tiennent pas sur une page PDF.");
        insertPageBreak(section);
        if (bottom(row) <= (Math.floor((y(row) + 0.5) / pageHeightPx) + 1) * pageHeightPx + 0.5) continue;
        throw new Error("Le titre et la première ligne de cotation ne tiennent pas sur une page PDF.");
      }
      const nextTable = document.createElement("table");
      const colgroup = currentTable.querySelector("colgroup");
      const thead = currentTable.tHead;
      if (colgroup) nextTable.appendChild(colgroup.cloneNode(true));
      if (thead) nextTable.appendChild(thead.cloneNode(true));
      const body = nextTable.createTBody();
      const continuation = document.createElement("p");
      continuation.className = "pdf-grade-continuation";
      continuation.textContent = continuationText;
      currentTable.after(continuation, nextTable);
      for (let rest = index; rest < rows.length; rest++) body.appendChild(rows[rest]);
      insertPageBreak(continuation);
      currentTable = nextTable;
      if (bottom(row) > (Math.floor((y(row) + 0.5) / pageHeightPx) + 1) * pageHeightPx + 0.5) {
        throw new Error("Une ligne de cotation ne tient pas après répétition de l'en-tête PDF.");
      }
    }
  }
  }
}

/** Canvas slicing cannot repeat CSS table-header-group. Repeat the real header
 * before each continuation page without changing any table data. */
/**
 * Filet de sécurité de la mise en page « fitContent », pour un tableau plus large que la page :
 * 1) les valeurs courtes peuvent passer à la ligne entre deux mots ; 2) le texte du tableau rapetisse
 * par demi-points jusqu'à 8,5 px ; 3) seulement alors, l'ancienne règle (coupure permise partout).
 */
export function relaxOverflowingFitTables(element: HTMLElement) {
  element.querySelectorAll<HTMLTableElement>("table.pdf-table--fit").forEach((table) => {
    const style = typeof getComputedStyle === "function" ? getComputedStyle(table) : undefined;
    const margins = (Number.parseFloat(style?.marginLeft ?? "") || 0) + (Number.parseFloat(style?.marginRight ?? "") || 0);
    const available = (table.parentElement?.clientWidth ?? element.clientWidth) - margins;
    const overflows = () => table.scrollWidth > available + 1;
    if (!overflows()) return;
    table.classList.add("pdf-table--fit-wrap");
    if (!overflows()) return;
    const start = Number.parseFloat(style?.fontSize ?? "") || 11;
    for (let size = start - 0.5; size >= 8.5; size -= 0.5) {
      table.style.fontSize = `${size}px`;
      table.querySelectorAll<HTMLElement>("th").forEach((cell) => { cell.style.fontSize = `${size}px`; });
      if (!overflows()) return;
    }
    table.classList.add("pdf-table--fit-relaxed");
  });
}

export function paginateStandardPdfTables(element: HTMLElement, pageHeightPx: number) {
  const top = () => element.getBoundingClientRect().top;
  const y = (node: Element) => node.getBoundingClientRect().top - top();
  const bottom = (node: Element) => node.getBoundingClientRect().bottom - top();
  const insertPageBreak = (node: Element) => {
    const spacer = document.createElement("div");
    spacer.className = "pdf-page-break";
    spacer.setAttribute("aria-hidden", "true");
    node.before(spacer);
    spacer.style.height = `${pdfPageBreakSpacerHeight(y(spacer), pageHeightPx)}px`;
  };
  let repeated = false;
  // Dans l'ordre du document : tableaux ET cadres du tableau de bord (« pdf-keep-together »).
  for (const node of Array.from(element.querySelectorAll<HTMLElement>("table, .pdf-keep-together"))) {
    if (!("tBodies" in node)) {
      // Lot 1.87.0 : un cadre plus petit qu'une page, qui chevaucherait deux pages, passe en entier sur la suivante
      // (avant, il était coupé dès qu'un tableau du même PDF était réparti sur plusieurs pages).
      const start = y(node);
      const height = bottom(node) - start;
      const pageEnd = (Math.floor((start + 0.5) / pageHeightPx) + 1) * pageHeightPx;
      if (height > 2 && height < pageHeightPx && bottom(node) > pageEnd + 0.5) {
        insertPageBreak(node);
        repeated = true;
      }
      continue;
    }
    const table = node as HTMLTableElement;
    if (table.closest(".consolidated-grade-class") || !table.tHead) continue;
    const rows = Array.from(table.tBodies[0]?.rows ?? []);
    // Accueil : titre en bas d'une page et première ligne sur la suivante → le titre suit son tableau.
    const title = table.matches(".dashboard-pdf > h2 + table") ? table.previousElementSibling : null;
    let currentTable = table;
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const pageEnd = (Math.floor((y(row) + 0.5) / pageHeightPx) + 1) * pageHeightPx;
      const titleLeftBehind = index === 0 && title !== null && y(title) + 0.5 < pageEnd - pageHeightPx;
      if (bottom(row) <= pageEnd + 0.5 && !titleLeftBehind) continue;
      if (bottom(row) - y(row) >= pageHeightPx) throw new Error("Une ligne de tableau est trop haute pour une page PDF.");
      if (index === 0 && currentTable === table) {
        const section = table.closest(".pdf-section");
        const start = section?.querySelector("table") === table ? section : table;
        insertPageBreak(start);
        if (bottom(row) <= (Math.floor((y(row) + 0.5) / pageHeightPx) + 1) * pageHeightPx + 0.5) continue;
        throw new Error("L'en-tête et la première ligne du tableau ne tiennent pas sur une page PDF.");
      }
      const nextTable = currentTable.cloneNode(false) as HTMLTableElement;
      const colgroup = currentTable.querySelector("colgroup");
      if (colgroup) nextTable.appendChild(colgroup.cloneNode(true));
      if (currentTable.tHead) nextTable.appendChild(currentTable.tHead.cloneNode(true));
      const body = nextTable.createTBody();
      // A financial/administrative total belongs after the last data row, not
      // at the bottom of the first physical page when the table continues.
      if (currentTable.tFoot) nextTable.appendChild(currentTable.tFoot);
      const continuation = document.createElement("p");
      continuation.className = "pdf-table-continuation";
      continuation.textContent = `${table.closest(".pdf-section")?.querySelector("h2")?.textContent ?? "Tableau"} (suite)`;
      currentTable.after(continuation, nextTable);
      for (let rest = index; rest < rows.length; rest++) body.appendChild(rows[rest]);
      insertPageBreak(continuation);
      currentTable = nextTable;
      repeated = true;
      if (bottom(row) > (Math.floor((y(row) + 0.5) / pageHeightPx) + 1) * pageHeightPx + 0.5) {
        throw new Error("Une ligne de tableau ne tient pas après répétition de l'en-tête PDF.");
      }
    }
  }
  return repeated;
}

export type ReceiptCashierGender = "F" | "M" | "Autre";

/** Au-delà de cette longueur, la description occupe toute la largeur du reçu. */
export const RECEIPT_DESCRIPTION_WIDE_THRESHOLD = 40;

export function receiptCashierFunction(gender?: ReceiptCashierGender | null) {
  return gender === "F" ? "Caissière" : "Caissier";
}

/** Contenu commun aux deux exemplaires (école et parent) du reçu de paiement. */
/** Lot « date de saisie hors ligne » : « Saisi hors ligne le 14/12/2026 à 16 h 05 » (vide pour un paiement en ligne). */
export function offlineCaptureLabel(payment: Pick<Payment, "offlineProposal" | "proposedAt">): string {
  if (payment.offlineProposal !== true || !payment.proposedAt || !Number.isFinite(Date.parse(payment.proposedAt))) return "";
  return `Saisi hors ligne le ${formatDateAtHour(payment.proposedAt)}`;
}

export function buildReceiptSections(payment: Payment, student: Student, feeType: { name: string }, cashierName = payment.cashierName, cashierGender?: ReceiptCashierGender | null) {
  const description = (payment.note ?? "").replace(/\s+/g, " ").trim();
  const cashier = (cashierName ?? "").trim();
  return [
    pdfInfoGrid([
      { label: "Reçu", value: payment.receiptNumber || "—" },
      { label: "Date", value: formatPdfDate(payment.paidAt) },
      ...(offlineCaptureLabel(payment) ? [{ label: "Saisie", value: offlineCaptureLabel(payment) }] : []),
      { label: "Élève", value: `${student.nom} ${student.postnom} ${student.prenom}`.trim() },
      { label: "Matricule", value: student.matricule },
      { label: "Classe", value: formatStudentClassName(student) },
      { label: "Type de frais", value: payment.feeName ?? feeType.name },
      ...(payment.collectionSchoolYearId ? [
        { label: "Nature", value: payment.formerStudent ? "Paiement d'un ancien élève (dette d'une année passée)" : "Règlement d'un arriéré" },
        { label: "Année de la créance", value: payment.debtSchoolYearName ?? payment.schoolYearId },
      ] : []),
      { label: "Montant payé", value: formatRecordedOperation(payment) },
      {
        label: "Description du paiement",
        value: description || "—",
        className: `receipt-description${description.length > RECEIPT_DESCRIPTION_WIDE_THRESHOLD ? " receipt-description--wide" : ""}`,
      },
    ], { className: "receipt-details" }),
    `
      <section class="signature-row receipt-signature">
        <div>
          <span>Signature et cachet</span>
          <strong></strong>
          <p class="receipt-signatory-name">${escapePdfHtml(cashier && cashier !== "-" ? cashier : "—")}</p>
          <p class="receipt-signatory-function">${escapePdfHtml(receiptCashierFunction(cashierGender))}</p>
        </div>
      </section>
    `,
  ];
}

export async function generateReceiptPdf(payment: Payment, student: Student, feeType: { name: string }, school: School, cashierName = payment.cashierName, cashierGender?: ReceiptCashierGender | null) {
  await renderAcadPdfPreview({ vectorText: true,
    filename: `recu-${student.matricule}-${payment.id}.pdf`,
    title: "Reçu de paiement",
    school,
    copyLabels: ["EXEMPLAIRE ÉCOLE", "EXEMPLAIRE PARENT"],
    singlePageFit: true,
    sections: buildReceiptSections(payment, student, feeType, cashierName, cashierGender),
  });
}

type PdfHtmlOptions = {
  title: string;
  school: School;
  year?: SchoolYear;
  subtitle?: string;
  studentCount?: number;
  generatedAt: Date;
  generatedAtLabel?: string;
  showGeneratedAt?: boolean;
  logoDataUrl: string;
  showDocumentTitle: boolean;
  centerDocumentTitle: boolean;
  sections: string[];
  pdfSettings: PdfGenerationSettings;
  renderWidth: number;
};

function buildPdfHtml(options: PdfHtmlOptions) {
  return `
    <style>${pdfStyles(options.pdfSettings, options.renderWidth)}</style>
    ${buildPdfContentHtml(options)}
  `;
}

function expensePdfField(expense: Expense, keys: string[]) {
  const record = expense as Expense & Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export async function generateExpensePdf(expense: Expense, school: School, year?: SchoolYear, cashierName = expense.cashierName) {
  const beneficiary = expensePdfField(expense, ["beneficiary", "beneficiaire", "supplier", "fournisseur", "providerName", "payee"]);
  const paymentMethod = expensePdfField(expense, ["paymentMethod", "modePaiement", "paymentMode", "mode"]);
  const reference = expensePdfField(expense, ["reference", "referenceNumber", "pieceNumber", "voucherNumber", "receiptNumber"]);
  await renderAcadPdfPreview({ vectorText: true,
    filename: `depense-${expense.spentAt}-${expense.id}.pdf`,
    title: "Justificatif de dépense",
    school,
    year,
    copyLabels: ["EXEMPLAIRE ÉCOLE", "EXEMPLAIRE BÉNÉFICIAIRE"],
    singlePageFit: true,
    sections: [
      `<section class="pdf-section expense-details">
        ${pdfInfoGrid([
          { label: "Date", value: recordedDateTime(expense.createdAt, expense.spentAt) },
          { label: "Libellé / motif", value: expense.description || expenseCategoryLabel(expense.category, expense.categoryDetail) },
          { label: "Catégorie", value: expenseCategoryLabel(expense.category, expense.categoryDetail) },
          { label: "Montant", value: formatRecordedOperation(expense) },
          { label: "Bénéficiaire / fournisseur", value: beneficiary || "-" },
          { label: "Caissier", value: cashierName || "-" },
          { label: "Mode de paiement", value: paymentMethod || "-" },
          { label: "Référence / pièce", value: reference || "-" },
        ])}
      </section>`,
      `<section class="signature-row">
        <div>
          <span>Signature et cachet</span>
          <strong></strong>
        </div>
      </section>`,
    ],
  });
}

/** Lot F : reçu du remboursement du trop-perçu (changement de classe), en deux exemplaires. */
export async function generateRefundPdf(refund: { receiptNumber: string; amount: number; currency: "USD" | "CDF"; paymentMethod: string; cashierName: string; createdAt: string },
  student: Pick<Student, "nom" | "postnom" | "prenom" | "matricule">, fromClassName: string, toClassName: string, school: School, year?: SchoolYear) {
  const studentName = [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ");
  await renderAcadPdfPreview({ vectorText: true,
    filename: `remboursement-${refund.receiptNumber}.pdf`,
    title: "Reçu de remboursement",
    school,
    year,
    copyLabels: ["EXEMPLAIRE ÉCOLE", "EXEMPLAIRE PARENT"],
    singlePageFit: true,
    sections: [
      `<section class="pdf-section expense-details">
        ${pdfInfoGrid([
          { label: "N° de reçu", value: refund.receiptNumber },
          { label: "Date", value: formatPdfDate(refund.createdAt) },
          { label: "Élève", value: studentName || "-" },
          { label: "Matricule", value: student.matricule || "-" },
          { label: "Changement de classe", value: `${fromClassName} → ${toClassName}` },
          { label: "Montant remboursé", value: formatRecordedOperation({ amount: refund.amount, currency: refund.currency }) },
          { label: "Mode de remboursement", value: refund.paymentMethod },
          { label: "Caissier", value: refund.cashierName || "-" },
        ])}
      </section>`,
      `<section class="signature-row">
        <div><span>Signature du caissier</span><strong></strong></div>
        <div><span>Signature du parent (reçu)</span><strong></strong></div>
      </section>`,
    ],
  });
}

export function buildTwoCopyPdfHtml({ copyLabels, renderHeight, ...options }: PdfHtmlOptions & {
  copyLabels: readonly [string, string];
  renderHeight: number;
}) {
  const renderCopy = (label: string) => `
    <article class="pdf-copy">
      <div class="pdf-copy-content">${buildPdfContentHtml(options, label)}</div>
      <footer class="pdf-copy-footer">Généré par Acadéa | ${escapePdfHtml(formatDateAtHour(options.generatedAt))}</footer>
    </article>
  `;

  return `
    <style>${pdfStyles(options.pdfSettings, options.renderWidth)}${twoCopyPdfStyles(renderHeight)}</style>
    <div class="two-copy-page">
      ${renderCopy(copyLabels[0])}
      <div class="pdf-cut-line" aria-label="Ligne de découpe"><span>Découper ici</span></div>
      ${renderCopy(copyLabels[1])}
    </div>
  `;
}

/** Nombre maximal de lettres du logo de secours (au-delà : initiales du nom). */
export const PDF_BRAND_MARK_MAX_LETTERS = 8;

/**
 * Logo de secours écrit en lettres quand l'école n'a pas d'image de logo.
 * Toujours sur UNE seule ligne, dans le carré : la taille des lettres diminue
 * avec leur nombre (avant, un sigle long comme « GSAGAPÉ » se coupait en lignes
 * de 3 lettres et la dernière débordait sous le carré, sur le bandeau).
 */
export function pdfFallbackBrandMark(school: Pick<School, "name"> & Partial<Pick<School, "acronym">>) {
  const acronym = (school.acronym ?? "").replace(/\s+/g, "").trim();
  const initials = school.name.split(/[\s.\-_/]+/).map((word) => Array.from(word).find((letter) => /[\p{L}\p{N}]/u.test(letter)) ?? "").join("");
  const raw = acronym || initials || school.name.trim().slice(0, 1);
  const letters = Array.from(raw.toLocaleUpperCase("fr")).slice(0, PDF_BRAND_MARK_MAX_LETTERS);
  if (!letters.length) return "";
  // Une capitale grasse occupe environ 0,72 em ; le carré fait environ 2,4 fois la taille de base.
  const scale = Math.min(1, Math.floor((3.1 / letters.length) * 100) / 100);
  return `<span class="brand-mark-letters" style="font-size:${scale}em">${escapePdfHtml(letters.join(""))}</span>`;
}

function buildPdfContentHtml({
  title,
  school,
  year,
  subtitle,
  studentCount,
  generatedAt,
  generatedAtLabel,
  showGeneratedAt,
  logoDataUrl,
  showDocumentTitle,
  centerDocumentTitle,
  sections,
}: PdfHtmlOptions, copyLabel?: string) {
  const schoolMotto = school.motto?.trim();
  return `
    <header class="pdf-header">
      <div class="brand-mark">
        ${
          logoDataUrl
            ? `<img src="${logoDataUrl}" alt="" />`
            : pdfFallbackBrandMark(school)
        }
      </div>
      <div class="school-block">
        <h1>${escapePdfHtml(school.name)}</h1>
        ${schoolMotto ? `<p class="school-motto">Devise : ${escapePdfHtml(schoolMotto)}</p>` : ""}
        <p>${escapePdfHtml([school.address, school.phone, school.email].filter(Boolean).join(" | "))}</p>
        ${year ? `<p>Année scolaire : <strong>${escapePdfHtml(year.name)}</strong></p>` : ""}
      </div>
    </header>
    ${copyLabel ? `<div class="pdf-copy-label">${escapePdfHtml(copyLabel)}</div>` : ""}
    ${showDocumentTitle ? `<div class="document-title${centerDocumentTitle ? " document-title--center" : ""}">
      <p>Acadéa</p>
      <h2>${escapePdfHtml(title)}</h2>
      ${subtitle ? `<span>${escapePdfHtml(subtitle)}</span>` : ""}
      ${showGeneratedAt !== false ? `<small>Date de génération : ${escapePdfHtml(generatedAtLabel ?? formatDateAtHour(generatedAt))}</small>` : ""}
      ${studentCount !== undefined ? `<small>Nombre d'élèves : ${escapePdfHtml(studentCount)}</small>` : ""}
    </div>` : ""}
    ${sections.join("")}
  `;
}

function twoCopyPdfStyles(renderHeight: number) {
  return `
    .two-copy-page {
      width: 100%;
      height: ${Math.max(0, renderHeight - 2)}px;
      display: grid;
      grid-template-rows: minmax(0, 1fr) 22px minmax(0, 1fr);
      overflow: hidden;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .pdf-copy {
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .pdf-copy-content { min-height: 0; }
    .pdf-copy-label {
      margin: 5px 12px 0;
      color: #2a9d8f;
      font-size: 7.5px;
      font-weight: 800;
      letter-spacing: normal;
      word-spacing: 0.12em;
      white-space: nowrap;
      word-break: normal;
      overflow-wrap: normal;
      text-align: right;
      text-transform: uppercase;
    }
    .pdf-copy .pdf-header {
      min-height: 40px;
      gap: 8px;
      padding: 6px 12px;
      border-bottom-width: 2px;
    }
    .pdf-copy .brand-mark { width: 34px; height: 34px; font-size: 14px; }
    .pdf-copy .school-block h1 { margin-bottom: 1px; font-size: 13px; line-height: 1.08; }
    .pdf-copy .school-block p { margin: 1px 0; font-size: 7px; line-height: 1.12; }
    .pdf-copy .document-title { margin: 4px 12px 5px; padding: 4px 7px 6px; }
    .pdf-copy .document-title p { font-size: 6.5px; }
    .pdf-copy .document-title h2 { font-size: 11.5px; line-height: 1.12; }
    .pdf-copy .document-title span,
    .pdf-copy .document-title small { margin-top: 2px; font-size: 7px; }
    .pdf-copy .pdf-section {
      margin: 0 12px 5px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .pdf-copy .pdf-section h2 { margin-bottom: 4px; padding-bottom: 3px; font-size: 9pt; }
    .pdf-copy .info-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px 6px;
      margin-bottom: 4px;
    }
    .pdf-copy .info-box { min-height: 35px; padding: 6px 6px; }
    .pdf-copy .info-box span { font-size: 6.5px; line-height: 1.2; }
    .pdf-copy .info-box strong { margin-top: 2px; font-size: 8.5px; line-height: 1.22; }
    .pdf-copy .signature-row { margin: 5px 12px 0; }
    .pdf-copy .signature-row div { width: 170px; font-size: 7.5px; }
    .pdf-copy .signature-row strong { margin-top: 18px; }
    .pdf-copy .receipt-description--wide { grid-column: 1 / -1; }
    .pdf-copy .receipt-description strong { white-space: normal; overflow-wrap: anywhere; }
    .pdf-copy .receipt-signature p { margin: 0; line-height: 1.2; }
    .pdf-copy .receipt-signature .receipt-signatory-name {
      margin-top: 3px;
      color: #14213d;
      font-size: 8.5px;
      font-weight: 800;
    }
    .pdf-copy .receipt-signature .receipt-signatory-function {
      margin-top: 1px;
      color: #475569;
      font-size: 7.5px;
    }
    .pdf-copy-footer {
      margin: auto 12px 4px;
      padding-top: 3px;
      border-top: 1px solid #dbe4ef;
      color: #64748b;
      font-size: 6.5px;
      line-height: 1.1;
    }
    .pdf-cut-line {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #64748b;
      font-size: 6.5px;
    }
    .pdf-cut-line::before {
      position: absolute;
      left: 12px;
      right: 12px;
      top: 50%;
      border-top: 1px dashed #94a3b8;
      content: "";
    }
    .pdf-cut-line span {
      position: relative;
      padding: 0 7px;
      background: #ffffff;
    }
  `;
}

function pdfStyles(pdfSettings: PdfGenerationSettings, renderWidth: number) {
  const fontFamily = resolvePdfFont(pdfSettings.fontFamily);
  const institutionalFontFamily = resolvePdfFont("Aptos");
  return `
    .acadea-pdf {
      width: ${renderWidth}px;
      box-sizing: border-box;
      background: #ffffff;
      color: #14213d;
      font-family: ${fontFamily};
      font-size: ${pdfSettings.fontSize}pt;
      line-height: ${pdfSettings.lineSpacing};
      letter-spacing: normal;
      word-spacing: 0.12em;
      text-rendering: geometricPrecision;
      font-kerning: normal;
      padding: 0 0 12px;
    }
    .acadea-pdf * {
      box-sizing: border-box;
      letter-spacing: normal !important;
      word-spacing: 0.12em !important;
      white-space: normal;
      word-break: normal;
      overflow-wrap: anywhere;
      hyphens: none;
    }
    .pdf-header {
      display: flex;
      gap: 12px;
      align-items: center;
      min-height: 54px;
      padding: 14px 18px;
      color: #ffffff;
      background: #14213d;
      border-bottom: 3px solid #2a9d8f;
      font-family: ${institutionalFontFamily};
      font-size: 10pt;
      line-height: 1.2;
      letter-spacing: normal;
      word-spacing: normal;
    }
    .pdf-header * {
      font-family: inherit;
      letter-spacing: normal;
      word-spacing: normal;
    }
    .brand-mark {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      border: 2px solid rgba(255,255,255,0.55);
      background: #ffffff;
      color: #14213d;
      font-size: 18px;
      font-weight: 800;
      flex: 0 0 auto;
    }
    .brand-mark { overflow: hidden; }
    .acadea-pdf .brand-mark .brand-mark-letters {
      display: inline-block;
      line-height: 1.3;
      text-align: center;
      white-space: nowrap !important;
      overflow-wrap: normal !important;
      word-break: keep-all !important;
    }
    .brand-mark img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    /* Poids explicite : la base Tailwind de l'application remet les titres h1/h2 en poids normal. */
    .school-block h1 {
      margin: 0 0 3px;
      font-size: 18px;
      font-weight: 800;
      line-height: 1.18;
    }
    .school-block p {
      margin: 2px 0;
      color: #e5edf6;
      font-size: 9.5px;
      line-height: 1.35;
    }
    .school-block .school-motto {
      font-weight: 700;
    }
    .document-title {
      margin: 14px 18px 12px;
      padding: 10px 12px;
      border: 1px solid #dbe4ef;
      background: #f8fafc;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }
    .document-title p {
      margin: 0 0 2px;
      color: #2a9d8f;
      font-size: 8.5px;
      font-weight: 800;
      letter-spacing: normal;
      word-spacing: normal;
      text-transform: uppercase;
    }
    .document-title h2 {
      margin: 0;
      color: #14213d;
      font-size: 17px;
      font-weight: 800;
      line-height: 1.28;
    }
    /*
     * html2canvas mesure la ligne de base avec l'interligne de la page de
     * l'application (1,5) et la descend encore de 2 px : avec un interligne
     * plus petit, la « Date de génération » était dessinée sur le bord du cadre.
     */
    .document-title span,
    .document-title small {
      display: block;
      margin-top: 4px;
      color: #526173;
      font-size: 9.5px;
      line-height: ${Math.max(1.5, pdfSettings.lineSpacing)};
    }
    .pdf-section {
      margin: 0 18px 12px;
      page-break-inside: auto;
      break-inside: auto;
    }
    /* Répartition des frais : un espace clair entre les trois tableaux. */
    .pdf-section.fee-allocation-table-pdf-section { margin-top: 24px; padding-top: 10px; border-top: 1px solid #d8dee6; }
    /* Répartition des frais (1.20.1) : un en-tête passe à la ligne entre deux mots, jamais au milieu d'un mot. */
    .acadea-pdf .fee-allocation-table-pdf-section th { padding: 5px; font-size: 9.5px; }
    .acadea-pdf .fee-allocation-table-pdf-section th, .acadea-pdf .fee-allocation-table-pdf-section th * { overflow-wrap: normal; word-break: keep-all; }
    .acadea-pdf .fee-allocation-table-pdf-section td, .acadea-pdf .fee-allocation-table-pdf-section td * { overflow-wrap: break-word; }
    /* F2 (28/11/2026) : colonnes de montants — passage à la ligne seulement entre deux mots, jamais au milieu d'un montant. */
    .acadea-pdf .fee-allocation-table-pdf-section td:not(:first-child), .acadea-pdf .fee-allocation-table-pdf-section td:not(:first-child) * { overflow-wrap: normal; word-break: keep-all; }
    .medical-record-pdf .pdf-section { margin-bottom: 6px; }
    .medical-record-pdf .pdf-section h2 { margin-bottom: 4px; padding-bottom: 3px; font-size: 9.5pt; }
    .medical-record-pdf .info-grid { gap: 5px 7px; margin-bottom: 3px; }
    .medical-record-pdf .info-box { min-height: 34px; padding: 5px 7px; }
    .medical-record-pdf .info-box span { font-size: 7.5px; }
    .medical-record-pdf .info-box strong { margin-top: 2px; font-size: 9px; line-height: 1.2; }
    .document-title--center { text-align: center; }
    .document-title--center h2 {
      font-weight: 800;
      letter-spacing: normal;
      word-spacing: normal;
      white-space: nowrap;
      overflow-wrap: normal;
    }
    .pdf-page-break {
      display: block;
      height: 0;
      margin: 0;
      padding: 0;
      line-height: 0;
      page-break-before: always;
      break-before: page;
    }
    .consolidated-grade-class > h2 {
      margin: 10px 18px 7px;
      color: #14213d;
      font-size: 13pt;
      font-weight: 800;
    }
    .pdf-grade-institution {
      margin: 10px 18px 0;
      color: #475569;
      font-size: 9pt;
      font-weight: 700;
    }
    .pdf-grade-continuation {
      margin: 10px 0 6px;
      padding: 5px 7px;
      border-left: 3px solid #2a9d8f;
      font-size: 10pt;
      font-weight: 700;
    }
    .pdf-section h2 {
      margin: 0 0 7px;
      padding-bottom: 5px;
      border-bottom: 1px solid #dbe4ef;
      color: #14213d;
      font-size: ${pdfSettings.fontSize + 1.5}pt;
      font-weight: 800;
      line-height: 1.35;
      page-break-after: avoid;
      break-after: avoid-page;
      letter-spacing: normal;
      word-spacing: normal;
      overflow-wrap: normal;
    }
    .pdf-section.statistics-pdf-section h2 {
      font-family: ${institutionalFontFamily};
      letter-spacing: normal;
      word-spacing: normal;
      white-space: normal;
      overflow-wrap: normal;
      text-rendering: geometricPrecision;
      font-kerning: normal;
      font-variant-ligatures: normal;
    }
    .pdf-section.statistics-summary-pdf-section .info-grid {
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 5px;
    }
    .pdf-section.statistics-summary-pdf-section .info-box {
      min-height: 48px;
      padding: 6px 5px;
    }
    .pdf-section.statistics-summary-pdf-section .info-box span {
      font-size: 7.5px;
      line-height: 1.15;
    }
    .pdf-section.statistics-summary-pdf-section .info-box strong {
      font-size: 11px;
      line-height: 1.15;
    }
    .pdf-section.report-section {
      margin-top: 16px;
    }
    .pdf-section.report-section h2 {
      margin-bottom: 4px;
    }
    .info-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 10px;
    }
    .personnel-identification-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 34mm;
      gap: 12px;
      align-items: stretch;
    }
    .personnel-lines { display: grid; gap: 4px; }
    .personnel-line {
      display: grid;
      grid-template-columns: minmax(120px, 35%) minmax(0, 1fr);
      gap: 8px;
      min-height: 22px;
      padding: 3px 0;
      border-bottom: 1px dotted #aab7c6;
      align-items: end;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .personnel-line span { color: #526173; font-size: 9pt; font-weight: 700; }
    .personnel-line strong { color: #14213d; font-size: 9.5pt; font-weight: 600; overflow-wrap: anywhere; }
    .personnel-photo-box {
      display: flex;
      min-height: 44mm;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      border: 1px solid #aab7c6;
      border-radius: 3px;
      background: #ffffff;
    }
    .personnel-photo-box img { width: 30mm; height: 38mm; object-fit: contain; }
    .personnel-photo-box > span:not(.personnel-photo-label) { color: #94a3b8; font-size: 14pt; }
    .personnel-photo-label { margin-bottom: 3px; color: #526173; font-size: 7.5pt; font-weight: 800; }
    .personnel-observations-section { min-height: 54px; }
    .personnel-observations { min-height: 32px; margin:0; white-space:pre-wrap; line-height:1.45; overflow-wrap:anywhere; }
    .personnel-closing { margin: 0 18px 12px; page-break-inside: avoid; break-inside: avoid; }
    .personnel-established-date { margin: 0; padding: 8px 0; border-top: 1px solid #dbe4ef; font-size: 9.5pt; }
    .personnel-signatures {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 36px;
      min-height: 35mm;
      margin-top: 8px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .personnel-signatures > div {
      display: flex;
      align-items: flex-end;
      justify-content: center;
      padding: 0 8px 4px;
      border-bottom: 1px solid #526173;
      text-align: center;
      font-size: 9pt;
      font-weight: 700;
    }
    .report-info-row .info-grid {
      grid-template-columns: repeat(${pdfSettings.pageSize === "A5" ? 2 : 4}, minmax(0, 1fr));
      gap: 5px;
      margin: 0 18px 12px;
    }
    .report-info-row .info-box {
      min-width: 0;
      padding: 6px 5px;
    }
    .report-info-row .info-box strong {
      font-size: 8.5px;
      overflow-wrap: anywhere;
    }
    .report-justified-text {
      margin: 0;
      text-align: justify;
      text-justify: inter-word;
      line-height: ${pdfSettings.lineSpacing};
    }
    .secretary-pdf-main-text {
      font-family: ${fontFamily};
      font-size: ${pdfSettings.fontSize}pt;
      line-height: ${pdfSettings.lineSpacing};
    }
    .report-signatories {
      display: grid;
      gap: 42px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .report-signatory-row {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 24px;
      align-items: end;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .report-signatory-row--1 .report-signatory {
      grid-column: 2;
    }
    .report-signatory-row--2 .report-signatory:first-child {
      grid-column: 1;
    }
    .report-signatory-row--2 .report-signatory:last-child {
      grid-column: 3;
    }
    .pdf-section:has(.report-signatories) {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .report-signatory {
      min-width: 0;
      padding-top: 42px;
      text-align: center;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .report-signatory span {
      display: block;
      overflow-wrap: anywhere;
    }
    .report-signatory-name { font-weight: 700; }
    .report-signatory-function { margin-top: 2px; }
    .report-signatures-block {
      margin: 28px 18px 0;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .info-box {
      min-height: 36px;
      padding: 8px 9px;
      border: 1px solid #dbe4ef;
      background: #ffffff;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }
    .info-box span {
      display: block;
      color: #64748b;
      font-size: 8px;
      line-height: 1.35;
      text-transform: uppercase;
    }
    .info-box strong {
      display: block;
      margin-top: 3px;
      color: #14213d;
      font-size: 10.5px;
      line-height: 1.42;
      overflow-wrap: anywhere;
    }
    table {
      width: 100%;
      max-width: 100%;
      border-collapse: collapse;
      table-layout: auto;
      margin-top: 6px;
      font-size: 12px;
      line-height: 1.42;
      page-break-inside: auto;
    }
    .pdf-table--wide { font-size: 11px; }
    /* Mise en page des listes (22/12/2026) : jamais un mot coupé au milieu ; valeurs courtes sur une ligne. */
    .acadea-pdf table.pdf-table--fit th, .acadea-pdf table.pdf-table--fit th *,
    .acadea-pdf table.pdf-table--fit td, .acadea-pdf table.pdf-table--fit td * { overflow-wrap: normal; word-break: normal; }
    /* Tableau posé sans cadre de section : même marge que les sections, jamais plus large que la marge. */
    .acadea-pdf > table.pdf-table--fit, .acadea-pdf > .info-grid:has(~ table.pdf-table--fit) { margin-left: 18px; margin-right: 18px; width: calc(100% - 36px); max-width: calc(100% - 36px); }
    .acadea-pdf table.pdf-table--fit .pdf-email-part,
    .acadea-pdf table.pdf-table--fit:not(.pdf-table--fit-relaxed) td.pdf-keepline, .acadea-pdf table.pdf-table--fit:not(.pdf-table--fit-relaxed) td.pdf-keepline * { white-space: nowrap; }
    .acadea-pdf table.pdf-table--fit:not(.pdf-table--fit-wrap) td.pdf-nowrap, .acadea-pdf table.pdf-table--fit:not(.pdf-table--fit-wrap) td.pdf-nowrap * { white-space: nowrap; }
    .acadea-pdf table.pdf-table--fit.pdf-table--fit-relaxed th, .acadea-pdf table.pdf-table--fit.pdf-table--fit-relaxed th *,
    .acadea-pdf table.pdf-table--fit.pdf-table--fit-relaxed td, .acadea-pdf table.pdf-table--fit.pdf-table--fit-relaxed td * { overflow-wrap: anywhere; white-space: normal; }
    .pdf-table--dense { font-size: 10.5px; }
    .pdf-table--dense th { font-size: 10.5px; }
    .grading-pdf-section table { table-layout: fixed; margin-top: 12px; font-size: 12px; }
    .grading-pdf-section col:first-child { width: 28% !important; }
    .grading-pdf-section col:not(:first-child) { width: 8% !important; }
    .grading-pdf-section th, .grading-pdf-section td { padding: 5px 2px; }
    .grading-pdf-section th { font-size: 11px; white-space: nowrap; overflow-wrap: normal; }
    .grading-pdf-section th:first-child, .grading-pdf-section td:first-child { text-align: left; }
    .grading-pdf-section th:nth-child(5), .grading-pdf-section th:nth-child(9), .grading-pdf-section th:nth-child(10) { background: #1e5a72; }
    .grading-pdf-section td:nth-child(5), .grading-pdf-section td:nth-child(9), .grading-pdf-section td:nth-child(10) { background: #edf7fa; font-weight: 700; }
    .consolidated-grade-totals-section table { table-layout: fixed; font-size: 10.5px; }
    .consolidated-grade-totals-section col:first-child { width: 20% !important; }
    .consolidated-grade-totals-section col:not(:first-child) { width: 8.888% !important; }
    .consolidated-grade-totals-section th, .consolidated-grade-totals-section td { padding: 4px 2px; }
    .consolidated-grade-totals-section .cell-inner { line-height: 1.2; }
    .consolidated-grade-totals-section th { font-size: 10.5px; }
    .consolidated-grade-totals-section th:nth-child(5), .consolidated-grade-totals-section th:nth-child(9), .consolidated-grade-totals-section th:nth-child(10) { background: #1e5a72; }
    .consolidated-grade-totals-section td:nth-child(5), .consolidated-grade-totals-section td:nth-child(9), .consolidated-grade-totals-section td:nth-child(10) { background: #edf7fa; font-weight: 700; }
    .pdf-grade-total-note { margin: 5px 0 0; color: #475569; font-size: 7.5px; }
    .pdf-table-continuation { margin: 6px 0 2px; color: #334155; font-size: 10px; font-weight: 700; }
    thead {
      display: table-header-group;
    }
    tbody {
      display: table-row-group;
    }
    th {
      padding: 6px 7px;
      border: 1px solid #b8c4d4;
      background: #14213d;
      color: #ffffff;
      font-size: 11px;
      line-height: 1.34;
      text-transform: uppercase;
      overflow-wrap: anywhere;
      word-spacing: normal;
      vertical-align: middle !important;
    }
    td {
      padding: 6px 7px;
      border: 1px solid #dbe4ef;
      color: #26364b;
      vertical-align: middle !important;
      overflow-wrap: anywhere;
      word-break: normal;
      line-height: 1.45;
    }
    .cell-inner {
      display: flex;
      min-height: 18px;
      width: 100%;
      align-items: center;
      justify-content: flex-start;
      line-height: 1.45;
      overflow-wrap: anywhere;
      word-break: normal;
      white-space: normal;
    }
    th .cell-inner {
      min-height: 16px;
      line-height: 1.34;
    }
    tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    tbody tr:nth-child(even) td {
      background: #f8fafc;
    }
    /* Horaire (14/12/2026) : heure réservée en jaune rayé, heure libre en bleu. */
    tbody tr.pdf-heure-bloquee td {
      background-color: #fef3c7;
      background-image: linear-gradient(135deg, #fde68a 25%, #fef3c7 25%, #fef3c7 50%, #fde68a 50%, #fde68a 75%, #fef3c7 75%);
      background-size: 16px 16px;
      color: #78350f;
      font-weight: 700;
    }
    tbody tr.pdf-heure-libre td {
      background: #e0f2fe;
      color: #075985;
      font-weight: 700;
    }
    tfoot td {
      background: #eef6f4;
      color: #14213d;
      font-weight: 800;
      text-align: center !important;
      vertical-align: middle !important;
      padding-top: 7px;
      padding-bottom: 7px;
      line-height: 1.45;
      word-spacing: normal;
    }
    tfoot .cell-inner,
    tfoot td {
      align-items: center;
      justify-content: center;
      text-align: center !important;
    }
    .align-right {
      text-align: right;
    }
    .align-right .cell-inner {
      justify-content: flex-end;
      text-align: right;
    }
    .align-center {
      text-align: center;
    }
    .align-center .cell-inner,
    .empty-cell .cell-inner {
      justify-content: center;
      text-align: center;
    }
    .empty-cell {
      padding: 14px;
      text-align: center;
      vertical-align: middle !important;
      color: #64748b;
    }
    .highlight-box {
      padding: 10px 12px;
      border: 1px solid #c7d7e5;
      background: #f8fafc;
      color: #14213d;
      font-weight: 700;
      line-height: 1.45;
      display: flex;
      align-items: center;
    }
    .signature-row {
      margin: 22px 18px 0;
      display: flex;
      justify-content: flex-end;
    }
    .signature-row div {
      width: 210px;
      text-align: center;
      color: #475569;
      font-size: 9.5px;
    }
    .signature-row strong {
      display: block;
      margin-top: 32px;
      border-top: 1px solid #14213d;
      height: 1px;
    }
    .outgoing-signature-row {
      margin: 36px 18px 0;
      display: grid;
      gap: 10px;
      justify-items: end;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .outgoing-visa-note {
      width: min(100%, 320px);
      margin-right: auto;
      color: #475569;
      font-size: 9.5px;
      line-height: 1.35;
    }
    .outgoing-signature-block {
      width: min(100%, 240px);
      color: #14213d;
      text-align: center;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .outgoing-signature-space,
    .outgoing-signatory-name,
    .outgoing-signatory-function,
    .outgoing-signatory-stamp {
      display: block;
    }
    .outgoing-signatory-name {
      font-weight: 700;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .outgoing-signatory-function {
      margin-top: 2px;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .outgoing-signatory-stamp {
      margin-top: 4px;
      color: #475569;
      font-size: 9.5px;
    }
  `;
}

function addPdfFooters(doc: PdfDoc, generatedAtText: string, showGeneratedAt = true) {
  const pages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight?.() ?? 297;

  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(220, 226, 235);
    doc.line(16, pageHeight - 14, pageWidth - 16, pageHeight - 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    // Étirement remis à 100 % : sinon le pied de page hérite de celui du dernier texte vectoriel (lettres espacées).
    const footerText = (text: string, x: number) => (doc as unknown as VectorPdfDoc).text(text, x, pageHeight - 8, { horizontalScale: 1 });
    if (showGeneratedAt) footerText(`Généré par Acadéa | ${generatedAtText}`, 16);
    footerText(`Page ${page} / ${pages}`, pageWidth - 38);
  }
}

/** Icônes de l'aperçu, les mêmes que dans PdfButton (l'aperçu est écrit en texte HTML, hors React). */
const pdfViewerIcon = (paths: string) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

function openPdfViewerShell({ filename, title }: { filename: string; title: string }) {
  const overlay = document.createElement("div");
  overlay.className = "acadea-pdf-viewer";
  overlay.innerHTML = `
    <style>
      .acadea-pdf-viewer {
        position: fixed;
        inset: 0;
        /* Le document fabriqué en coulisse (largeur d'une page) dépasse l'écran d'un téléphone, qui élargit alors la page :
           l'aperçu garde la largeur de l'écran (et jamais plus que la zone visible sur ordinateur). */
        right: auto;
        width: min(100%, 100vw);
        z-index: 9999;
        background: #0f172a;
        color: #e2e8f0;
        font-family: "Noto Sans", "DejaVu Sans", "Segoe UI", Arial, Helvetica, sans-serif;
      }
      .acadea-pdf-viewer * { box-sizing: border-box; }
      .acadea-pdf-viewer__toolbar {
        display: flex;
        min-height: 58px;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 14px;
        background: #14213d;
        border-bottom: 1px solid rgba(255,255,255,0.12);
      }
      .acadea-pdf-viewer__title { min-width: 0; }
      .acadea-pdf-viewer__title strong {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 14px;
      }
      /* « PDF » et ✕ (Pacifique, 29/12/2026) : même taille, à droite du titre, au téléphone comme sur ordinateur. */
      .acadea-pdf-viewer a[data-pdf-download],
      .acadea-pdf-viewer button[data-pdf-close] { display: inline-flex; flex: 0 0 5rem; width: 5rem; height: 40px; align-items: center; justify-content: center; gap: 8px; padding: 0; font-size: 14px; font-weight: 600; }
      .acadea-pdf-viewer a[data-pdf-download] { background: #ffffff; color: #14213d; }
      .acadea-pdf-viewer a[data-pdf-download]:hover { background: #e2e8f0; }
      .acadea-pdf-viewer__title span { color: #94a3b8; font-size: 12px; }
      .acadea-pdf-viewer__actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
      }
      .acadea-pdf-viewer button,
      .acadea-pdf-viewer a {
        border: 1px solid rgba(255,255,255,0.18);
        background: rgba(255,255,255,0.08);
        color: #ffffff;
        padding: 8px 10px;
        font: inherit;
        font-size: 13px;
        text-decoration: none;
        cursor: pointer;
      }
      .acadea-pdf-viewer button:hover,
      .acadea-pdf-viewer a:hover { background: rgba(255,255,255,0.16); }
      .acadea-pdf-viewer__body {
        height: calc(100vh - 58px);
        overflow: auto;
        padding: 18px;
      }
      /* 7/12/2026 : pendant la fabrication, l'écran de chargement d'Acadéa (mêmes classes et mêmes couleurs, clair ou
         sombre, styles dans index.html), centré dans la zone du document. Animations en rotation et opacité seulement. */
      .acadea-pdf-viewer__loading.acadea-splash {
        min-height: calc(100vh - 96px);
        border-radius: 12px;
      }
      .acadea-pdf-viewer__step {
        margin: 2px 0 0;
        color: var(--splash-ink);
        font-size: 14px;
        opacity: 0.72;
        animation: acadea-pdf-step 1.8s ease-in-out infinite;
      }
      @keyframes acadea-pdf-step { 50% { opacity: 0.35; } }
      .acadea-pdf-viewer__loading[data-pdf-error] { gap: 10px; }
      .acadea-pdf-viewer__error {
        margin: 0;
        max-width: 420px;
        color: var(--splash-ink);
        font-size: 16px;
        font-weight: 600;
      }
      .acadea-pdf-viewer__error + p {
        margin: 0;
        max-width: 420px;
        color: var(--splash-ink);
        opacity: 0.75;
        font-size: 14px;
      }
      @media (min-width: 1024px) {
        .acadea-pdf-viewer__error { max-width: 640px; font-size: 24px; }
        .acadea-pdf-viewer__error + p { max-width: 640px; font-size: 18px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .acadea-pdf-viewer__step { animation: none; }
      }
      .acadea-pdf-viewer__mobile-message {
        display: none;
        margin-bottom: 10px;
        border: 1px solid rgba(255,255,255,0.16);
        background: rgba(255,255,255,0.08);
        color: #e2e8f0;
        padding: 10px 12px;
        font-size: 13px;
        line-height: 1.4;
      }
      .acadea-pdf-viewer iframe {
        display: none;
        width: 100%;
        height: calc(100vh - 96px);
        border: 0;
        background: #ffffff;
        transform-origin: top center;
        margin: 0 auto;
      }
      .acadea-pdf-viewer__actions [disabled],
      .acadea-pdf-viewer__actions [aria-disabled="true"] {
        cursor: wait;
        opacity: 0.5;
        pointer-events: none;
      }
      @media (max-width: 720px) {
        .acadea-pdf-viewer__toolbar { display: grid; grid-template-columns: minmax(0, 1fr) 5rem 5rem; gap: 8px; }
        .acadea-pdf-viewer__actions { display: contents; }
        .acadea-pdf-viewer__title strong { white-space: normal; overflow-wrap: break-word; }
        .acadea-pdf-viewer__body { padding: 8px; }
        .acadea-pdf-viewer__loading.acadea-splash { min-height: calc(100vh - 224px); }
        .acadea-pdf-viewer iframe { height: calc(100vh - 154px); }
      }
      /* Barre commune (ButtonBar) : au téléphone, les autres boutons sont sur une ligne, sous le titre, « PDF » et ✕. */
      .acadea-pdf-viewer__bar { display: contents; }
      @media (max-width: 720px) { .acadea-pdf-viewer__bar { display: flex; grid-column: 1 / -1; grid-row: 2; gap: 8px; } .acadea-pdf-viewer__bar > * { flex: 1 1 auto; text-align: center; } }
      @media (max-width: 639.98px) {
        .acadea-pdf-viewer__bar > * { display: flex; align-items: center; justify-content: center; }
        .acadea-pdf-viewer__title { max-width: 100%; }
      }
    </style>
    <div class="acadea-pdf-viewer__toolbar">
      <div class="acadea-pdf-viewer__title">
        <strong>${escapePdfHtml(title)}</strong>
        <span>Aperçu PDF Acadéa</span>
      </div>
      <div class="acadea-pdf-viewer__actions">
        <div class="acadea-pdf-viewer__bar" data-button-bar>
        <a data-pdf-open href="#" target="_blank" rel="noopener" aria-disabled="true">Ouvrir le PDF</a>
        <button type="button" data-pdf-print disabled>Imprimer</button>
        <button type="button" data-pdf-zoom-out disabled>-</button>
        <button type="button" data-pdf-zoom-in disabled>+</button>
        </div>
        <a data-pdf-download href="#" download="${escapePdfHtml(filename)}" target="_blank" rel="noopener" aria-disabled="true">${pdfViewerIcon('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>')}PDF</a>
        <button type="button" data-pdf-close aria-label="Fermer" title="Fermer">${pdfViewerIcon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>')}</button>
      </div>
    </div>
    <div class="acadea-pdf-viewer__body">
      <div class="acadea-pdf-viewer__loading acadea-splash" data-pdf-loading role="status" aria-live="polite">${pdfLoadingSplashHtml()}</div>
      <div class="acadea-pdf-viewer__mobile-message" data-pdf-mobile-message>
        Si l'aperçu ne s'affiche pas sur ce téléphone, ouvrez le document avec le lecteur PDF de l'appareil ou utilisez le bouton PDF.
      </div>
      <iframe data-pdf-frame title="${escapePdfHtml(title)}"></iframe>
    </div>
  `;

  document.body.appendChild(overlay);
  const frame = overlay.querySelector<HTMLIFrameElement>("[data-pdf-frame]");
  const loading = overlay.querySelector<HTMLElement>("[data-pdf-loading]");
  const mobileMessage = overlay.querySelector<HTMLElement>("[data-pdf-mobile-message]");
  const openButton = overlay.querySelector<HTMLAnchorElement>("[data-pdf-open]");
  const download = overlay.querySelector<HTMLAnchorElement>("[data-pdf-download]");
  const printButton = overlay.querySelector<HTMLButtonElement>("[data-pdf-print]");
  const zoomOut = overlay.querySelector<HTMLButtonElement>("[data-pdf-zoom-out]");
  const zoomIn = overlay.querySelector<HTMLButtonElement>("[data-pdf-zoom-in]");
  const close = overlay.querySelector<HTMLButtonElement>("[data-pdf-close]");
  let zoom = 1;

  const bar = overlay.querySelector<HTMLElement>("[data-button-bar]");
  const stopFollowing = bar && typeof ResizeObserver !== "undefined" ? followBar(bar) : undefined;
  close?.addEventListener("click", () => { stopFollowing?.(); overlay.remove(); });
  printButton?.addEventListener("click", () => {
    frame?.contentWindow?.focus();
    frame?.contentWindow?.print();
  });
  zoomOut?.addEventListener("click", () => {
    if (!frame) return;
    zoom = Math.max(0.6, zoom - 0.1);
    frame.style.transform = `scale(${zoom})`;
    frame.style.width = `${100 / zoom}%`;
  });
  zoomIn?.addEventListener("click", () => {
    if (!frame) return;
    zoom = Math.min(1.8, zoom + 0.1);
    frame.style.transform = `scale(${zoom})`;
    frame.style.width = `${100 / zoom}%`;
  });

  return { overlay, frame, loading, mobileMessage, openButton, download, printButton, zoomOut, zoomIn };
}

function showPdfInViewer({
  viewer,
  url,
}: {
  viewer: ReturnType<typeof openPdfViewerShell>;
  url: string;
  filename: string;
  title: string;
}) {
  // Aperçu fermé pendant la fabrication : rien à afficher, le PDF est libéré tout de suite.
  if (!viewer.overlay.isConnected) {
    URL.revokeObjectURL(url);
    return;
  }
  const isMobile = isMobilePdfDevice();
  if (viewer.loading) viewer.loading.style.display = "none";
  if (viewer.openButton) {
    viewer.openButton.href = url;
    viewer.openButton.setAttribute("aria-disabled", "false");
    viewer.openButton.addEventListener("click", (event) => {
      event.preventDefault();
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (!opened) window.location.href = url;
    });
  }
  if (viewer.download) {
    viewer.download.href = url;
    viewer.download.setAttribute("aria-disabled", "false");
  }
  if (isMobile) {
    viewer.frame?.removeAttribute("src");
    viewer.frame?.style.setProperty("display", "none");
    if (viewer.mobileMessage) viewer.mobileMessage.style.display = "block";
  } else {
    viewer.frame?.addEventListener(
      "load",
      () => {
        if (viewer.mobileMessage) viewer.mobileMessage.style.display = "none";
      },
      { once: true },
    );
    viewer.frame?.setAttribute("src", url);
    if (viewer.frame) viewer.frame.style.display = "block";
    viewer.printButton?.removeAttribute("disabled");
    viewer.zoomOut?.removeAttribute("disabled");
    viewer.zoomIn?.removeAttribute("disabled");
  }
  viewer.overlay.addEventListener("click", (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.closest("[data-pdf-close]")) return;
    URL.revokeObjectURL(url);
  });
}

/** L'écran de chargement d'Acadéa (boule, anneaux, « A » du logo), fait du même dessin que AcadeaSplash, sans copie,
 * avec la petite phrase « Préparation du PDF… ». */
export function pdfLoadingSplashHtml() {
  return `<div class="acadea-splash__mark" aria-hidden="true"><span class="acadea-splash__ring acadea-splash__ring--outer"></span><span class="acadea-splash__ring acadea-splash__ring--inner"></span><span class="acadea-splash__core">${ACADEA_SPLASH_A_SVG}</span></div>`
    + `<p class="acadea-pdf-viewer__step">Préparation du PDF…</p>`;
}

/** Le PDF n'a pas pu être fabriqué : le chargement s'arrête et laisse place à un message clair. */
function showPdfError(viewer: ReturnType<typeof openPdfViewerShell>, message: string) {
  if (viewer.loading) {
    viewer.loading.setAttribute("data-pdf-error", "");
    viewer.loading.setAttribute("role", "alert");
    viewer.loading.replaceChildren();
    const title = document.createElement("p");
    title.className = "acadea-pdf-viewer__error";
    title.textContent = message;
    const hint = document.createElement("p");
    hint.textContent = "Fermez cet aperçu puis réessayez. Si le problème continue, vérifiez la connexion Internet.";
    viewer.loading.append(title, hint);
    viewer.loading.style.display = "grid";
  }
}

function isMobilePdfDevice() {
  const userAgent = navigator.userAgent || "";
  const mobileUserAgent = /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
  const coarsePointer = window.matchMedia?.("(pointer: coarse)")?.matches ?? false;

  return mobileUserAgent || (coarsePointer && window.innerWidth <= 900);
}

const logoDataUrlCache = new Map<string, Promise<string>>();

async function fetchLogoDataUrl(logoUrl: string) {
  const response = await fetch(logoUrl);
  if (!response.ok) return "";
  const blob = await response.blob();
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => resolve("");
    reader.readAsDataURL(blob);
  });
}

async function loadLogoDataUrl(logoUrl?: string) {
  if (!logoUrl) return "";
  const cached = logoDataUrlCache.get(logoUrl);
  if (cached) return cached;
  const request = fetchLogoDataUrl(logoUrl).catch(() => "");
  logoDataUrlCache.set(logoUrl, request);
  return request;
}
