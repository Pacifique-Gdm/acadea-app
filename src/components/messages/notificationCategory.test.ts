import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MessageDrawerContent } from "./MessageDrawerContent";
import { notificationCategory } from "./notificationCategory";
import type { AppNotification, AppUser, School } from "../../types";

const css = readFileSync(new URL("./messagerie.css", import.meta.url), "utf8");
const TYPES = {
  terminal: ["attendance"],
  argent: ["payment", "financial_correction", "allocation_alert"],
  ordinaire: ["valve", "availability", "observation", "grade_publication", "first_course", "class_visit", "school_leave"],
} as const;
const notice = (type: string, extra: Partial<AppNotification> = {}) => ({ id: type, schoolId: "s1", schoolYearId: "y1", recipientUserId: "u1", type, title: "Titre", body: "Texte", createdAt: "2026-12-29T09:00:00.000Z", read: false, ...extra }) as AppNotification;
const render = (notifications: AppNotification[], role: AppUser["role"] = "parent") => renderToStaticMarkup(createElement(MessageDrawerContent, {
  user: { id: "u1", role, schoolId: "s1", name: "Personne" } as AppUser, data: { users: [] }, yearData: { auditLogs: [], messages: [], notifications: [], parents: [], students: [], users: [] },
  school: { id: "s1" } as School, notifications, roleLabels: {} as Record<AppUser["role"], string>,
}));

describe("messagerie : styles « terminal » et « argent »", () => {
  it("range chaque type existant dans sa catégorie", () => {
    for (const [category, types] of Object.entries(TYPES)) for (const type of types) {
      expect(notificationCategory(notice(type)), type).toBe(category);
      expect(render([notice(type)])).toContain(`data-notification-category="${category}"`);
    }
  });
  it("ne se fie jamais au texte : des cotes qui parlent d'un paiement restent ordinaires", () => {
    const html = render([notice("grade_publication", { body: "Paiement enregistré, présence enregistrée" })]);
    expect(html).toContain('data-notification-category="ordinaire"');
    expect(html).not.toContain("msg-note-icone");
  });
  it("une icône nommée pour le terminal et pour l'argent, et le même « Non lu » partout", () => {
    expect(render([notice("attendance")])).toContain('aria-label="Terminal"');
    expect(render([notice("payment")])).toContain('aria-label="Argent"');
    const badges = Object.values(TYPES).flat().map((type) => render([notice(type)]).match(/<span class="[^"]*">Non lu<\/span>/)?.[0]);
    expect(new Set(badges).size).toBe(1);
    expect(badges[0]).toBeTruthy();
  });
  it("le Super admin ne voit aucun texte de notification : seulement leur nombre", () => {
    const source = readFileSync(new URL("../../modules/platform/PlatformMessages.tsx", import.meta.url), "utf8");
    expect(source).not.toMatch(/NotificationCard|MessageDrawerContent/);
    expect(source.match(/notifications\.map\([^\n]*/g)).toEqual([expect.stringContaining("updateDoc")]);
  });
  it("contrastes d'au moins 4,5:1, en clair et en sombre", () => {
    const value = (selector: string, property: string) => {
      const block = css.split("\n").filter((line) => line.startsWith(`${selector} {`)).map((line) => line.match(new RegExp(`[ {]${property}: (#[0-9a-f]{6})`))?.[1]).find(Boolean);
      if (!block) throw new Error(`${selector} : ${property} introuvable`);
      return block;
    };
    const light = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4).reduce((sum, part, index) => sum + part * [0.2126, 0.7152, 0.0722][index], 0);
    const contrast = (left: string, right: string) => { const [low, high] = [light(left), light(right)].sort((a, b) => a - b); return (high + 0.05) / (low + 0.05); };
    for (const dark of ["", "html.dark "]) {
      const texts = dark ? ["#e2e8f0", "#cbd5e1"] : ["#0f172a", "#334155", "#475569"];
      for (const category of Object.keys(TYPES)) for (const text of texts) expect(contrast(text, value(`${dark}.msg-note-${category}`, "background-color")), `${dark}${category} ${text}`).toBeGreaterThanOrEqual(4.5);
      for (const category of ["terminal", "argent"]) expect(contrast(value(`${dark}.msg-note-icone`, "color"), value(`${dark}.msg-note-${category} .msg-note-icone`, "background-color")), `${dark}icône ${category}`).toBeGreaterThanOrEqual(4.5);
      for (const badge of ["non-lu", "lu"]) expect(contrast(value(`${dark}.msg-badge-${badge}`, "color"), value(`${dark}.msg-badge-${badge}`, "background-color")), `${dark}${badge}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
