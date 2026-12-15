import { STORAGE_NOT_PERSISTED_MESSAGE } from "../components/offline/offlinePaymentNotices";

type StorageApi = { persisted?: () => Promise<boolean>; persist?: () => Promise<boolean> } | undefined;
type Memo = Pick<Storage, "getItem" | "setItem"> | undefined;

/**
 * Lot « date de saisie hors ligne » (14/12/2026) : demande au téléphone de ne jamais effacer seul les paiements
 * gardés hors ligne. S'il refuse, le Caissier est prévenu UNE seule fois (par compte et par appareil).
 * Renvoie le message à montrer, ou "" s'il n'y a rien à dire.
 */
export async function requestPersistentOfflineStorage(
  userId: string,
  storage: StorageApi = typeof navigator !== "undefined" ? navigator.storage : undefined,
  memo: Memo = typeof localStorage !== "undefined" ? localStorage : undefined,
): Promise<string> {
  let persisted = false;
  try {
    persisted = (await storage?.persisted?.()) === true || (await storage?.persist?.()) === true;
  } catch { persisted = false; }
  if (persisted) return "";
  const key = `acadea-offline-persist-warned:${userId}`;
  try {
    if (memo?.getItem(key)) return "";
    memo?.setItem(key, new Date().toISOString());
  } catch { /* mémoire du navigateur indisponible : on prévient quand même */ }
  return STORAGE_NOT_PERSISTED_MESSAGE;
}
