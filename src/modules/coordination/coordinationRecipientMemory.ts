// Petit lot « Message » (9/12/2026) : destinataires de la Coordination gardés en mémoire pendant la session.
// Revenir sur une école déjà choisie (ou sur le groupe « Parents ») les affiche tout de suite, sans lecture Firebase.
// La clé contient l'école, le groupe et le compteur de la flèche ↻ : appuyer sur ↻ demande une nouvelle lecture.
// La mémoire est vidée au changement de compte (useSchoolMessageRecipients → forgetAllMessageRecipients).
import type { CoordinationRecipient } from "../../services/coordinationMessaging";
import { createLoadCache } from "../../utils/loadCache";

export const coordinationRecipientMemory = createLoadCache<CoordinationRecipient[]>(40);
export const coordinationRecipientKey = (schoolId: string, group: "staff" | "parents", refreshToken: number) => `${schoolId}|${group}|${refreshToken}`;
export function clearCoordinationRecipientMemory() { coordinationRecipientMemory.clear(); }
