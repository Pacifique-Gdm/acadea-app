// Rappel « Élèves à placer » (12/12/2026) : toucher le rappel ouvre le Menu sur une famille dépliée.
// L'Accueil (ou l'écran Élèves du Secrétaire) demande l'ouverture ; App et le portail du Secrétaire passent
// sur l'onglet Menu ; le Menu lit la famille demandée à son ouverture.
export const MENU_OPEN_EVENT = "acadea:open-menu";
let pendingFamily: string | null = null;

export function requestMenuFamily(familyId: string) {
  pendingFamily = familyId;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(MENU_OPEN_EVENT, { detail: familyId }));
}

/** Fiche de présence du personnel (départs anticipés, 26/12/2026) : demandée depuis un message, lue une seule fois par le Menu. */
let pendingStaffSheet = false;
export function requestStaffAttendanceSheet() {
  pendingStaffSheet = true;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(MENU_OPEN_EVENT));
}
export function takePendingStaffSheet() {
  const wanted = pendingStaffSheet;
  pendingStaffSheet = false;
  return wanted;
}

/** Famille demandée (une seule fois), ou null. */
export function takePendingMenuFamily() {
  const familyId = pendingFamily;
  pendingFamily = null;
  return familyId;
}
