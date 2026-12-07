// 7/12/2026 — lot « Accueil en relief léger + logo » : montants en 6 cases, blocs séparés, dates françaises,
// mot du logo identique avant et après le chargement du code, petite icône « A » sans accent.
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AcadeaSplash } from "../../components/ui/AcadeaSplash";
import { ACADEA_A_SVG, ACADEA_WORDMARK_SVG } from "../../components/ui/acadeaWordmark";
import { formatCurrencyMoney } from "../../utils/currency";
import { ReliefAmounts, ReliefTable } from "./AccueilRelief";
import { FinancialFeeShareChart } from "./Dashboard";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const text = (html: string) => html.replace(/<[^>]*>/g, "");

describe("Accueil en relief léger", () => {
  it("les montants restent écrits exactement pareil, chacun dans sa case", () => {
    for (const currency of ["CDF", "USD"] as const) {
      const values = [24_000_000, 0, 450.5, 2_400_000_000, 1, 99_999.99].map((value) => formatCurrencyMoney(value, currency));
      const html = renderToStaticMarkup(createElement(ReliefAmounts, { items: values.map((value, index): [string, string] => [`Case ${index}`, value]) }));
      expect(html.match(/class="relief-case"/g)).toHaveLength(6);
      for (const value of values) expect(text(html)).toContain(value);
    }
  });

  it("l'anneau garde les proportions exactes des parts", () => {
    const html = renderToStaticMarkup(createElement(FinancialFeeShareChart, { rows: [{ name: "Minerval", amount: 75, percentage: 75, color: "#2563eb" }, { name: "Impayés", amount: 25, percentage: 25, color: "#dc2626" }] }));
    expect(html).toContain("conic-gradient(#2563eb 0% 75%, #dc2626 75% 100%)");
  });

  it("le tableau reste dans sa boîte, sa barre est cachée tant qu'il tient dans l'écran", () => {
    const html = renderToStaticMarkup(createElement(ReliefTable, null, createElement("div", { className: "mt-3 overflow-x-auto" })));
    expect(html).toContain('<div class="relief-barre-place" hidden="">');
    expect(html).toContain('role="scrollbar"');
  });

  it("école et Coordination : dates « 07/12/2026 » dans Transactions du jour, jamais la date brute", () => {
    for (const path of ["./Dashboard.tsx", "../coordination/CoordinationDashboard.tsx"]) {
      const source = read(path);
      expect(source).toContain("{transaction.label} | {formatDashboardPdfDate(transaction.date)}");
      expect(source).not.toContain("transaction.date.slice(0, 10)");
      expect(source).toContain("<ReliefAmounts items={[");
    }
  });
});

describe("logo : écran de chargement et icônes", () => {
  it("le mot du logo est le même dans index.html et dans l'application", () => {
    const html = renderToStaticMarkup(createElement(AcadeaSplash));
    const page = read("../../../index.html");
    for (const source of [html, page]) {
      expect(source).toContain(ACADEA_WORDMARK_SVG);
      expect(source).toContain(ACADEA_A_SVG);
    }
    // Sombre : bleu éclairci, sans plaque ni slogan visible.
    expect(page).toMatch(/html\.dark :is\(\.acadea-splash__word, \.acadea-logo\) path:not\([^{]*\{ fill: url\(#acadea-sombre\); \}/);
    expect(html + page).not.toContain("acadea-splash__plate");
    for (const source of [html, page]) expect(source).toContain('<p class="acadea-splash__slogan">La gestion scolaire dans ma poche</p>');
  });

  it("petite icône de notification : 96 × 96, blanc sur transparent, un seul sommet centré (pas d'accent)", () => {
    const png = readFileSync(new URL("../../../public/icons/notification-badge.png", import.meta.url));
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
    expect([width, height, png[24], png[25]]).toEqual([96, 96, 8, 6]);
    const parts: Buffer[] = [];
    for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
    const raw = inflateSync(Buffer.concat(parts)), stride = width * 4, pixels = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < stride; x++) {
      const filter = raw[y * (stride + 1)], value = raw[y * (stride + 1) + 1 + x]!;
      const a = x >= 4 ? pixels[y * stride + x - 4]! : 0, b = y ? pixels[(y - 1) * stride + x]! : 0, c = x >= 4 && y ? pixels[(y - 1) * stride + x - 4]! : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      pixels[y * stride + x] = value + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter!]!;
    }
    const opaque = (y: number) => Array.from({ length: width }, (_, x) => x).filter((x) => pixels[y * stride + x * 4 + 3]! > 127);
    const top = Array.from({ length: height }, (_, y) => y).find((y) => opaque(y).length)!;
    for (let y = top; y < top + 12; y++) {
      const row = opaque(y);
      expect(Math.abs((row[0]! + row.at(-1)!) / 2 - 47.5)).toBeLessThan(1.5);
    }
    expect(pixels[3]).toBe(0);
    expect([...pixels.subarray(40 * stride, 41 * stride)].every((value, index, row) => row[index - (index % 4) + 3]! < 255 || value === 255)).toBe(true);
    expect(read("../../../public/favicon.svg").match(/<path/g)).toHaveLength(1);
  });
});
