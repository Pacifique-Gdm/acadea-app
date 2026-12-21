// Carte d'un terminal biométrique (demande de Pacifique, 21/12/2026) : chaque bouton ouvre son action ;
// Désactiver / Réactiver ; Remplacer (ancien désactivé seulement à l'enregistrement) ; Modifier garde la fiche ;
// libellés « Identifiant de l'appareil » et « Identifiant du terminal ».
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BiometricTerminal } from "../../types";
import { replacedTerminal, terminalFromForm, toggleTerminalStatus } from "./terminalActions";

const source = readFileSync(new URL("./PlatformModule.tsx", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const terminal = (extra: Partial<BiometricTerminal> = {}): BiometricTerminal => ({
  id: "t1", terminalId: "t1", schoolId: "s1", serialNumber: "SN-1", brand: "Hikvision", model: "DS-K1T", name: "Entrée", location: "Portail",
  status: "connected", createdAt: "2026-12-01T08:00:00.000Z", updatedAt: "2026-12-01T08:00:00.000Z", lastSyncAt: "2026-12-20T07:00:00.000Z", ...extra,
});
const card = source.slice(source.indexOf("{biometricSchoolTerminals.map((terminal) => ("), source.indexOf("<TerminalSyncPanel terminal={terminal}"));

describe("chaque bouton de la carte ouvre son action", () => {
  it("Modifier, Désactiver/Réactiver, Remplacer, Tester la connexion, Supprimer", () => {
    expect(card).toContain("<button onClick={() => openEditTerminalForm(terminal)}");
    expect(card).toMatch(/\{terminal\.status === "disabled"\n\s*\? <button onClick=\{\(\) => toggleTerminalActive\(terminal\)\}[^>]*>Réactiver<\/button>\n\s*: <button onClick=\{\(\) => toggleTerminalActive\(terminal\)\}[^>]*>Désactiver<\/button>\}/);
    expect(card).toContain("<button onClick={() => openReplaceTerminal(terminal)}");
    expect(card).toContain("<button onClick={testTerminalConnection}");
    expect(card).toContain("<button onClick={() => openDeleteTerminalDialog(terminal)}");
    for (const fn of ["function openEditTerminalForm(", "function toggleTerminalActive(", "function openReplaceTerminal(", "function testTerminalConnection(", "function openDeleteTerminalDialog("]) expect(source).toContain(fn);
  });

  it("Modifier et Ajouter : le formulaire se montre tout de suite (défilement + premier champ)", () => {
    expect(source).toContain('if (!replacingTerminal) form.scrollIntoView({ block: "start", behavior: "smooth" });');
    expect(source).toContain('form.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });');
    expect(source).toContain("}, [terminalFormOpen, editingTerminalId, replacingTerminal]);");
    expect(source).toContain("{terminalFormOpen && !replacingTerminal && terminalFormBody}");
  });

  it("Remplacer : fenêtre avec ✕, phrase d'explication, formulaire pré-rempli ; rien ne change au clic", () => {
    const dialog = source.slice(source.indexOf("{replacingTerminal && terminalFormOpen && ("), source.indexOf("{terminalDeleteTarget && ("));
    expect(dialog).toContain('<AdminDrawer title="Remplacer le terminal" onClose={askCloseReplaceTerminal} closeLabel="Annuler le remplacement du terminal">');
    expect(dialog).toContain("dans cette école ; l'ancien sera désactivé quand le nouveau sera enregistré ; ses passages et présences sont gardés.");
    expect(dialog).toContain("{terminalFormBody}");
    const open = source.slice(source.indexOf("function openReplaceTerminal("), source.indexOf("function openDeleteTerminalDialog("));
    expect(open).toContain("name: `${terminal.name} - remplacement`");
    expect(open).toContain('serialNumber: "",');
    expect(open).not.toMatch(/setTerminalStatus|updateData/);
  });
});

describe("Désactiver / Réactiver", () => {
  it("Désactiver garde le statut d'avant ; Réactiver le remet actif", () => {
    const off = toggleTerminalStatus(terminal());
    expect(off).toMatchObject({ ok: true, next: { status: "disabled", statusBeforeDisabled: "connected" } });
    const on = toggleTerminalStatus((off as { next: BiometricTerminal }).next);
    expect(on).toMatchObject({ ok: true, message: "Terminal réactivé.", next: { status: "connected" } });
    expect((on as { next: BiometricTerminal }).next).not.toHaveProperty("statusBeforeDisabled");
  });

  it("sans statut d'avant : connecté s'il a déjà envoyé, sinon non configuré", () => {
    expect(toggleTerminalStatus(terminal({ status: "disabled" }))).toMatchObject({ ok: true, next: { status: "connected" } });
    expect(toggleTerminalStatus(terminal({ status: "disabled", lastSyncAt: undefined }))).toMatchObject({ ok: true, next: { status: "unconfigured" } });
  });

  it("un terminal remplacé ne se réactive pas (message clair)", () => {
    const result = toggleTerminalStatus(terminal({ status: "disabled", replacedByTerminalId: "t2" }), { name: "Entrée - remplacement", serialNumber: "SN-2" });
    expect(result).toEqual({ ok: false, message: "Ce terminal a été remplacé par « Entrée - remplacement » (SN-2) : il ne peut pas être réactivé." });
  });
});

describe("Remplacer et Modifier", () => {
  it("à l'enregistrement du nouveau : l'ancien est désactivé et le lien est noté", () => {
    expect(replacedTerminal(terminal(), "t2", "2026-12-21T10:00:00.000Z", "sa")).toMatchObject({ status: "disabled", statusBeforeDisabled: "connected", replacedByTerminalId: "t2", updatedBy: "sa", schoolId: "s1" });
  });

  it("Modifier garde le réglage de vérification, la clé et l'heure du terminal", () => {
    const existing = terminal({ verificationRule: "card_and_fingerprint", keyStatus: "active", lastClockOffsetSeconds: 3, deviceId: "DEV", notes: "Note" } as Partial<BiometricTerminal>);
    const next = terminalFromForm({ existing, terminalId: "t1", schoolId: "s1", nowIso: "2026-12-21T10:00:00.000Z", userId: "sa", form: { name: " Entrée 2 ", brand: "Hikvision", model: "DS-K1T", serialNumber: "SN-1", deviceId: "", location: "Portail", notes: "" } });
    expect(next).toMatchObject({ name: "Entrée 2", verificationRule: "card_and_fingerprint", keyStatus: "active", lastClockOffsetSeconds: 3, lastSyncAt: "2026-12-20T07:00:00.000Z", status: "connected" });
    expect(next).not.toHaveProperty("deviceId");
    expect(next).not.toHaveProperty("notes");
  });

  it("saveTerminal : remplacement seulement dans la même école, ancien désactivé dans la même écriture", () => {
    const save = source.slice(source.indexOf("function saveTerminal("), source.indexOf("function setTerminalStatus("));
    expect(save).toContain("replacingTerminal && replacingTerminal.schoolId === biometricSchool.id");
    expect(save).toContain("const oldTerminal = replaced ? replacedTerminal(replaced, nextTerminal.id, now, user.id) : undefined;");
    expect(save).toContain("const nextTerminal = terminalFromForm({ existing, terminalId, schoolId: biometricSchool.id, form: terminalForm, nowIso: now, userId: user.id });");
  });
});

describe("rangement des boutons de la carte", () => {
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  it("ordre : Modifier, Remplacer, Désactiver/Réactiver, Tester la connexion ; Supprimer seul en dessous", () => {
    const grid = card.slice(card.indexOf('<div className="terminal-actions__grid">'), card.indexOf("data-terminal-delete="));
    const order = ["data-terminal-edit=", "data-terminal-replace=", "data-terminal-toggle=", "data-terminal-test="].map((mark) => grid.indexOf(mark));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(card).toMatch(/<\/div>\n\s*<button onClick=\{\(\) => openDeleteTerminalDialog\(terminal\)\} className="terminal-action terminal-actions__delete/);
  });
  it("règle CSS : deux colonnes égales, quatre seulement si la carte a la place ; marge de 12 px ; même hauteur", () => {
    expect(css).toContain(".terminal-actions { container-type: inline-size; display: grid; gap: 16px; min-width: 0; }");
    expect(css).toContain(".terminal-actions__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }");
    expect(css).toContain("@container (min-width: 600px) { .terminal-actions__grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }");
    expect(css).toMatch(/\.terminal-action \{[^}]*padding: 8px 12px;[^}]*overflow-wrap: anywhere;/);
  });
});

describe("libellés des identifiants", () => {
  it("« Identifiant de l'appareil (facultatif) », « Identifiant de l'appareil », « Identifiant du terminal » ; plus de Device ID ni Terminal ID", () => {
    expect(source).toContain("Identifiant de l'appareil (facultatif)");
    expect(source).toContain('<InfoRow label="Identifiant de l\'appareil" value={terminal.deviceId || "-"} />');
    expect(source).toContain('<InfoRow label="Identifiant du terminal" value={terminal.terminalId} />');
    expect(source).not.toMatch(/Device ID|Terminal ID/);
  });
});
