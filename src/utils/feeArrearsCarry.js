// Lot « Arriérés par type de frais » (décision de Pacifique, 10/12/2026) : mêmes règles à l'écran et au serveur.
// Un frais sans réglage reporte son reste (Oui). Seul « carryArrears: false » arrête le report,
// et seulement au passage d'année : les frais d'une année archivée ne se modifient plus.
export const STOP_CARRY_PHRASE = "NE PLUS REPORTER CE FRAIS";
export const CARRY_PHRASE = "REPORTER CE FRAIS";

/** Vrai si le reste non payé de ce frais devient un arriéré l'année suivante. */
export function feeCarriesArrears(fee) {
  return fee?.carryArrears !== false;
}

const yesNo = (value) => (value ? "Oui" : "Non");
const dateFr = (iso) => { const date = new Date(iso); return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("fr-FR", { timeZone: "Africa/Kinshasa" }); };

/** Lignes de l'historique montrées à l'Administrateur (condition de Pacifique, 11/12/2026), plus récente d'abord.
 * Un frais créé avant cette version n'a pas de ligne « création » : il finit par « Oui (avant l'interrupteur) ». */
export function describeArrearsHistory(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const lines = list.map((entry) => {
    const who = entry.actorName ? ` · ${entry.actorName}` : "";
    const when = dateFr(entry.createdAt);
    return entry.kind === "creation"
      ? `${when} · ${yesNo(entry.carryArrears !== false)} (création du frais)${who}`
      : `${when} · ${yesNo(entry.previous !== false)} → ${yesNo(entry.carryArrears !== false)}${who}`;
  });
  if (!list.some((entry) => entry.kind === "creation")) lines.push("Oui (avant l'interrupteur)");
  return lines;
}

/** Phrase à taper pour passer l'interrupteur à la valeur demandée. */
export function carryArrearsPhrase(nextCarry) {
  return nextCarry ? CARRY_PHRASE : STOP_CARRY_PHRASE;
}
