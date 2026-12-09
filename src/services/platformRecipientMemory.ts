// Petit lot « Message » (9/12/2026) : pages de destinataires du Super administrateur déjà reçues pendant la session,
// pour les afficher tout de suite au retour sur un choix (aucune attente, aucune lecture). Vidée avec le cache des pages.
import type { PlatformRecipientPage, PlatformRecipientRole } from "./schoolMessaging";

const values = new Map<string, PlatformRecipientPage>();
export const platformRecipientValueKey = (role: PlatformRecipientRole, query: string, page: number) => `${role}|${query.trim().toLowerCase()}|${page}`;
export function rememberPlatformRecipientPage(key: string, value: PlatformRecipientPage) { values.set(key, value); }
export function clearPlatformRecipientValues() { values.clear(); }
export const peekPlatformRecipientPage = (role: PlatformRecipientRole, query: string, page: number) => values.get(platformRecipientValueKey(role, query, page));
