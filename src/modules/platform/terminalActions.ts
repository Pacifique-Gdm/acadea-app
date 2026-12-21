// Carte d'un terminal biométrique (demande de Pacifique, 21/12/2026) : calculs seulement, sans écran.
// « Désactiver » / « Réactiver », « Remplacer » (l'ancien n'est désactivé qu'à l'enregistrement du nouveau),
// « Modifier » (la fiche garde tous ses autres champs).
import type { BiometricTerminal, BiometricTerminalStatus } from "../../types";

export type TerminalFormValues = { name: string; brand: string; model: string; serialNumber: string; deviceId: string; location: string; notes: string };

/** Fiche après « Désactiver » ou « Réactiver » ; refus en français pour un terminal remplacé. */
export function toggleTerminalStatus(terminal: BiometricTerminal, replacement?: Pick<BiometricTerminal, "name" | "serialNumber">):
  { ok: true; next: BiometricTerminal; message: string } | { ok: false; message: string } {
  if (terminal.status !== "disabled") {
    return { ok: true, next: { ...terminal, status: "disabled", statusBeforeDisabled: terminal.status }, message: "Terminal désactivé : ses envois sont refusés jusqu'à la réactivation." };
  }
  if (terminal.replacedByTerminalId) {
    return { ok: false, message: `Ce terminal a été remplacé${replacement ? ` par « ${replacement.name} » (${replacement.serialNumber})` : ""} : il ne peut pas être réactivé.` };
  }
  const before = terminal.statusBeforeDisabled;
  // Statut d'avant ; sinon celui d'un terminal en service : « connecté » s'il a déjà envoyé, sinon « non configuré ».
  const status: BiometricTerminalStatus = before && before !== "disabled" ? before : terminal.lastSyncAt ? "connected" : "unconfigured";
  const next: BiometricTerminal = { ...terminal, status };
  delete next.statusBeforeDisabled;
  return { ok: true, next, message: "Terminal réactivé." };
}

/** Ancien terminal au moment où le nouveau est enregistré : désactivé, lien noté. */
export function replacedTerminal(old: BiometricTerminal, newTerminalId: string, nowIso: string, userId: string): BiometricTerminal {
  return {
    ...old,
    status: "disabled",
    ...(old.status !== "disabled" ? { statusBeforeDisabled: old.status } : {}),
    replacedByTerminalId: newTerminalId,
    updatedAt: nowIso,
    updatedBy: userId,
  };
}

/** Fiche enregistrée par le formulaire : une modification garde tous les autres champs (réglage, clé, heure…). */
export function terminalFromForm(input: { existing?: BiometricTerminal; terminalId: string; schoolId: string; form: TerminalFormValues; nowIso: string; userId: string }): BiometricTerminal {
  const { existing, terminalId, schoolId, form, nowIso, userId } = input;
  const next: BiometricTerminal = {
    ...(existing ?? {}),
    id: existing?.id ?? terminalId,
    terminalId,
    schoolId,
    name: form.name.trim(),
    brand: form.brand.trim(),
    model: form.model.trim(),
    serialNumber: form.serialNumber.trim(),
    location: form.location.trim(),
    status: existing?.status ?? "unconfigured",
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
    createdBy: existing?.createdBy ?? userId,
    updatedBy: userId,
  };
  const deviceId = form.deviceId.trim();
  const notes = form.notes.trim();
  if (deviceId) next.deviceId = deviceId; else delete next.deviceId;
  if (notes) next.notes = notes; else delete next.notes;
  return next;
}
