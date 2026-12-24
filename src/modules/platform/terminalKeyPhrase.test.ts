import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NEW_KEY_PHRASE, newKeyPhraseMatches, notTyped } from "./terminalKeyPhrase";

// « Nouvelle clé » (Pacifique, 24/12/2026) : après « Oui », la phrase est tapée à la main, pour chaque appareil.
const panel = readFileSync("src/modules/platform/TerminalSyncPanel.tsx", "utf8").replace(/\r\n/g, "\n");

describe("phrase « GÉNÉRER UNE NOUVELLE CLÉ »", () => {
  it("acceptée avec ou sans accents, en majuscules ou en minuscules", () => {
    expect(NEW_KEY_PHRASE).toBe("GÉNÉRER UNE NOUVELLE CLÉ");
    for (const typed of [NEW_KEY_PHRASE, "GENERER UNE NOUVELLE CLE", "générer une nouvelle clé", "generer une nouvelle cle", "Générer une nouvelle clé "]) expect(newKeyPhraseMatches(typed)).toBe(true);
  });
  it("jamais vide, incomplète, avec une faute ou un mot de trop", () => {
    for (const typed of ["", " ", "GÉNÉRER", "GÉNÉRER UNE NOUVELLE", "GÉNÉRER UNE NOUVELLE CL", "GÉNÉRER UNE NOUVELE CLÉ", "GÉNÉRER  UNE NOUVELLE CLÉ", "GÉNÉRERUNENOUVELLECLÉ", "GÉNÉRER UNE NOUVELLE CLÉ PC", "GÉNÉRER UNE NOUVELLE CLEF", "OUI"]) expect(newKeyPhraseMatches(typed)).toBe(false);
  });
  it("un texte collé, déposé ou rempli tout seul est refusé ; une lettre tapée est acceptée", () => {
    for (const type of ["insertFromPaste", "insertFromDrop", "insertFromYank", "insertReplacementText"]) expect(notTyped(type)).toBe(true);
    for (const type of ["insertText", "insertCompositionText", "deleteContentBackward", undefined]) expect(notTyped(type)).toBe(false);
  });
  it("« Oui » ouvre la phrase sans rien créer ; seul le bouton de la phrase exacte remplace une clé valable", () => {
    expect(panel).toContain('onClick={() => { setPhrase(""); setQuestion({ action: "phrase", deviceId: device.id }); }}');
    expect(panel).toContain("disabled={Boolean(busy) || !newKeyPhraseMatches(phrase)} onClick={() => { if (newKeyPhraseMatches(phrase)) void issue(device); }}");
    // L'autre appel est « Créer la clé », montré seulement quand l'appareil n'a aucune clé valable.
    expect(panel.match(/void issue\(/g)).toHaveLength(2);
    expect(panel).toMatch(/\{device\.status === "active"\n\s+\? <button[^\n]+>Nouvelle clé<\/button>\n\s+: <button[^\n]+void issue\(device\)/);
  });
  it("consigne non copiable, collage et glisser bloqués, rappel au nom de l'appareil", () => {
    expect(panel).toContain('<p className="select-none text-sm text-slate-700" onCopy={block} onContextMenu={block}>');
    expect(panel).toContain("data-terminal-device-phrase data-saisie-gardee>");
    expect(panel).toContain("onPaste={block} onDrop={block} onDragOver={block} onContextMenu={block}");
    expect(panel).toContain("L'ancienne clé de «\\u00a0${device.name}\\u00a0» cesse de marcher tout de suite.");
  });
});
