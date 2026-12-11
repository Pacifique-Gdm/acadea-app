// Lot « Arriérés par type de frais » (décision de Pacifique, 10/12/2026) : mêmes règles à l'écran et au serveur.
// Un frais sans réglage reporte son reste (Oui). Seul « carryArrears: false » arrête le report,
// et seulement au passage d'année : les frais d'une année archivée ne se modifient plus.
export const STOP_CARRY_PHRASE = "NE PLUS REPORTER CE FRAIS";
export const CARRY_PHRASE = "REPORTER CE FRAIS";

/** Vrai si le reste non payé de ce frais devient un arriéré l'année suivante. */
export function feeCarriesArrears(fee) {
  return fee?.carryArrears !== false;
}

/** Phrase à taper pour passer l'interrupteur à la valeur demandée. */
export function carryArrearsPhrase(nextCarry) {
  return nextCarry ? CARRY_PHRASE : STOP_CARRY_PHRASE;
}
