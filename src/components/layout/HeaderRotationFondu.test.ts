// 7/12/2026 — en-tête en alternance : 10 secondes par information, fondu croisé d'environ 1 seconde (demande de Pacifique).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeaderRotation, startHeaderRotation } from "./HeaderRotation";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
const items = [
  { primary: "Bonjour, Marie KABILA", secondary: "Caissier · 2026-2027" },
  { primary: "Complexe Scolaire au nom très long qui ne tient pas sur un petit téléphone", secondary: "" },
  { primary: "12, avenue des Écoles", secondary: "+243 900 000 000" },
];

describe("en-tête : 10 secondes par information", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("rien ne change avant 10 secondes, puis un seul changement toutes les 10 secondes", () => {
    const next = vi.fn();
    const stop = startHeaderRotation(3, next);
    vi.advanceTimersByTime(9_999);
    expect(next).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(next).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(20_000);
    expect(next).toHaveBeenCalledTimes(3);
    stop?.();
  });

  it("la minuterie est arrêtée proprement ; aucune minuterie pour une seule information", () => {
    const next = vi.fn();
    startHeaderRotation(2, next)?.();
    expect(vi.getTimerCount()).toBe(0);
    expect(startHeaderRotation(1, next)).toBeUndefined();
    expect(startHeaderRotation(0, next)).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(next).not.toHaveBeenCalled();
  });
});

describe("en-tête : fondu croisé sans saut", () => {
  it("toutes les informations sont superposées dans une hauteur fixe, une seule est visible", () => {
    const html = renderToStaticMarkup(createElement(HeaderRotation, { items }));
    expect(html).toContain('class="relative h-9 min-w-0 flex-1"');
    expect(html.match(/header-rotation-item absolute inset-0/g)).toHaveLength(3);
    expect(html.match(/opacity-100/g)).toHaveLength(1);
    expect(html.match(/opacity-0/g)).toHaveLength(2);
  });

  it("un lecteur d'écran lit chaque information une seule fois", () => {
    const html = renderToStaticMarkup(createElement(HeaderRotation, { items }));
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(3);
    const spoken = /<p class="sr-only" aria-live="off">([^<]*)<\/p>/.exec(html)?.[1] ?? "";
    for (const { primary } of items) expect(spoken.split(primary)).toHaveLength(2);
  });

  it("fondu d'une seconde ; « moins d'animations » : changement direct, les informations continuent de changer", () => {
    const styles = read("../../styles.css");
    expect(styles).toContain(".header-rotation-item { transition: opacity 1s ease-in-out; }");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce) { .header-rotation-item { transition: none; } }");
    const source = read("./HeaderRotation.tsx");
    expect(source).not.toContain("slice(0, 1)");
    expect(source).not.toContain("prefers-reduced-motion"); // même alternance pour tous : seul le fondu disparaît, dans le CSS
  });
});
