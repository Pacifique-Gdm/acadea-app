// 9/12/2026 (accord de Pacifique) : comptes vus par le Super admin et changement de mot de passe.
// Le Super admin ne reçoit que six champs par compte : aucune donnée financière.
import { auth } from "../firebase";
import { getCurrentFirebaseIdToken } from "./auth";
import { resolveApiUrl } from "../config/apiUrl";
import { apiErrorMessage } from "../utils/rateLimitErrors";

export const PASSWORD_MIN_LENGTH = 6;

export type ManagedAccount = { id: string; name: string; email: string; role: string; status: "active" | "inactive"; lastLoginAt: string | null };
export type NameParts = { lastName: string; middleName: string; firstName: string };
export type AccountHistoryLine = { at: string; actorName: string; byOwner: boolean; changes: string };
export type ManagedAccountDetail = { account: ManagedAccount; nameParts: NameParts | null; gender: string; sexToVerify?: boolean; phone: string; history: AccountHistoryLine[] };

async function post<T>(endpoint: string, body: Record<string, unknown>, fallback: string, idToken?: string): Promise<T> {
  const token = idToken ?? await getCurrentFirebaseIdToken();
  let response: Response;
  try {
    response = await fetch(resolveApiUrl(endpoint), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Connexion indisponible. Rien n'a été confirmé par le serveur.");
  }
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!response.ok) throw new Error(apiErrorMessage(response.status, payload, fallback));
  return payload;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

export function parseManagedAccount(value: unknown): ManagedAccount {
  const row = (value ?? {}) as Record<string, unknown>;
  if (!text(row.id) || !text(row.role)) throw new Error("Compte incomplet.");
  return { id: text(row.id), name: text(row.name), email: text(row.email), role: text(row.role), status: row.status === "inactive" ? "inactive" : "active", lastLoginAt: text(row.lastLoginAt) || null };
}

export async function loadSchoolAccounts(schoolId: string) {
  const payload = await post<{ accounts?: unknown[] }>("/api/manage-school", { action: "school-accounts", schoolId }, "Impossible de charger les comptes de cette école.");
  return (payload.accounts ?? []).map(parseManagedAccount);
}

function parseNameParts(value: unknown): NameParts | null {
  if (!value || typeof value !== "object") return null;
  const parts = value as Record<string, unknown>;
  return { lastName: text(parts.lastName), middleName: text(parts.middleName), firstName: text(parts.firstName) };
}

export async function loadManagedAccount(userId: string): Promise<ManagedAccountDetail> {
  const payload = await post<{ account?: unknown; nameParts?: unknown; gender?: unknown; sexToVerify?: unknown; phone?: unknown; history?: unknown[] }>("/api/manage-school", { action: "user-account", userId }, "Impossible d'ouvrir ce compte.");
  const history = (payload.history ?? []).map((item) => {
    const line = (item ?? {}) as Record<string, unknown>;
    return { at: text(line.at), actorName: text(line.actorName), byOwner: line.byOwner === true, changes: text(line.changes) };
  });
  return { account: parseManagedAccount(payload.account), nameParts: parseNameParts(payload.nameParts), gender: text(payload.gender), ...(payload.sexToVerify === true ? { sexToVerify: true } : {}), phone: text(payload.phone), history };
}

export async function saveManagedAccount(input: { userId: string; name?: string; nameParts?: NameParts; gender?: string; phone?: string; email: string; password?: string }) {
  const body: Record<string, unknown> = { action: "update-user-account", userId: input.userId, email: input.email };
  if (input.nameParts) body.nameParts = input.nameParts;
  if (input.gender !== undefined) body.gender = input.gender;
  else body.name = input.name ?? "";
  if (input.phone !== undefined) body.phone = input.phone;
  if (input.password) body.password = input.password;
  const payload = await post<{ account?: unknown; nameParts?: unknown; gender?: unknown; phone?: unknown; changes?: string }>("/api/manage-school", body, "Modification impossible.");
  return { account: parseManagedAccount(payload.account), nameParts: parseNameParts(payload.nameParts), gender: text(payload.gender), phone: text(payload.phone), changes: text(payload.changes) };
}

/** Mot de passe proposé par « Générer » : 10 caractères sans lettres ambiguës (0/O, 1/l/I), tirés au hasard sûr. */
export function generatePassword(length = 10) {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  return Array.from(values, (value) => alphabet[value % alphabet.length]).join("");
}

const OWN_PASSWORD_ERRORS: Record<string, string> = {
  "auth/wrong-password": "Le mot de passe actuel est faux.",
  "auth/invalid-credential": "Le mot de passe actuel est faux.",
  "auth/invalid-login-credentials": "Le mot de passe actuel est faux.",
  "auth/too-many-requests": "Trop d'essais. Patientez quelques minutes puis réessayez.",
  "auth/weak-password": `Le nouveau mot de passe doit avoir au moins ${PASSWORD_MIN_LENGTH} caractères.`,
  "auth/network-request-failed": "Connexion indisponible. Le mot de passe n'a pas été changé.",
  "auth/requires-recent-login": "Reconnectez-vous puis recommencez.",
};

export function ownPasswordProblem(current: string, next: string, confirmation: string) {
  if (!current) return "Tapez votre mot de passe actuel.";
  if (next.length < PASSWORD_MIN_LENGTH) return `Le nouveau mot de passe doit avoir au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  if (next !== confirmation) return "Les deux nouveaux mots de passe ne sont pas identiques.";
  if (next === current) return "Le nouveau mot de passe doit être différent de l'actuel.";
  return "";
}

/**
 * Changement de son propre mot de passe : Firebase vérifie l'ancien dans le navigateur, puis enregistre le nouveau.
 * Le serveur ne reçoit jamais le mot de passe ; il écrit seulement la trace (qui, quand, quoi).
 */
export async function changeOwnPassword(current: string, next: string) {
  const user = (auth as { currentUser?: { email: string | null } | null } | null)?.currentUser;
  if (!user?.email) throw new Error("Connexion requise.");
  const authModule = await import("firebase/auth");
  try {
    await authModule.reauthenticateWithCredential(user, authModule.EmailAuthProvider.credential(user.email, current));
    await authModule.updatePassword(user, next);
  } catch (cause) {
    const code = typeof (cause as { code?: unknown })?.code === "string" ? (cause as { code: string }).code : "";
    throw new Error(OWN_PASSWORD_ERRORS[code] ?? "Le mot de passe n'a pas pu être changé. Réessayez.");
  }
  // 14/12/2026 : Firebase annule tout jeton dont l'heure de CONNEXION est plus ancienne que la seconde du changement, et
  // renouveler un jeton ne change pas cette heure. Quand la vérification et le changement tombaient sur deux secondes
  // différentes, la trace était refusée deux fois puis perdue. Se reconnecter ici, avec le nouveau mot de passe, règle l'heure.
  await authModule.reauthenticateWithCredential(user, authModule.EmailAuthProvider.credential(user.email, next)).catch(() => undefined);
  // La trace ne bloque jamais : le mot de passe est déjà changé.
  // Petit lot 2 (10/12/2026) : changer le mot de passe annule les anciens jetons, et le serveur refuse un jeton annulé
  // (verifyIdToken(token, true)). La trace part donc avec un jeton NEUF pris après le changement ; si le serveur le refuse
  // encore (même seconde que l'annulation), un second jeton neuf est pris un peu plus tard, une seule fois.
  await sendOwnPasswordTrace(() => authModule.getIdToken(user as Parameters<typeof authModule.getIdToken>[0], true)).catch(() => undefined);
}

/** Envoie la trace « changé par la personne elle-même » avec un jeton neuf ; une seule nouvelle tentative. */
export async function sendOwnPasswordTrace(freshToken: () => Promise<string>, waitMs = 1500) {
  try {
    return await post("/api/provision-school-account", { action: "own-password-changed" }, "Trace non écrite.", await freshToken());
  } catch {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return post("/api/provision-school-account", { action: "own-password-changed" }, "Trace non écrite.", await freshToken());
  }
}
