// 24/12/2026 (Pacifique) : présences et absences SEULEMENT pour une école réellement connectée à un terminal.
// École connectée = au moins un terminal actif avec une clé active, ET au moins un VRAI passage (heure sûre) déjà reçu.
// Sinon : aucune absence, nulle part. École connectée : absences comptées à partir du jour du premier envoi, jamais avant.
// Règle unique, partagée par le serveur et les écrans (fichier sans accès direct à la base ni secret).

export const NOT_CONNECTED = Object.freeze({ connected: false, since: null });
export const NOT_CONNECTED_MESSAGE = "La présence par terminal n'est pas encore active dans votre école. Elle s'activera automatiquement dès que votre terminal enverra son premier passage.";
/** Statuts qui disent qu'un élève n'était pas là. */
export const ABSENCE_STATUSES = Object.freeze(["absent", "excused"]);

/** Une absence peut-elle être comptée ce jour-là ? Connexion inconnue (chargement, erreur) = non. */
export function absenceCountedOn(connection, date) {
  return Boolean(connection?.connected && connection.since && typeof date === "string" && date >= connection.since);
}

/** Présence enregistrée à montrer : une absence d'un jour non compté n'est jamais montrée. */
export function shownAttendanceRecord(record, connection) {
  return record && ABSENCE_STATUSES.includes(record.status) && !absenceCountedOn(connection, record.attendanceDate) ? undefined : record;
}

function localDay(iso, timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** Marques d'un passage dont l'heure n'est pas sûre : horloge pas à l'heure, écart à vérifier, heure future. */
const UNSURE_TIME = ["clock_unreliable", "clock_drift", "future_time"];
/** L'heure de ce passage est-elle sûre ? Seul un tel passage est un VRAI passage pour activer l'école (Pacifique, 26/12/2026). */
export const sureTime = (passage) => !UNSURE_TIME.some((flag) => passage?.flags?.includes(flag));

/**
 * Premier VRAI passage reçu de ce terminal pour SON école actuelle ; null = aucun. « sure » sur la fiche : note vérifiée, aucune
 * lecture de passages (at: null = seulement des passages douteux jusqu'ici). Note plus ancienne : elle a pu être écrite par un message
 * d'état (T1, 25/12/2026) ou par un passage douteux ; on relit donc l'envoi noté, et tous les passages seulement s'il ne prouve rien.
 */
export async function firstSyncOf(db, terminal) {
  const noted = terminal.firstSync?.schoolId === terminal.schoolId ? terminal.firstSync : null;
  if (noted?.sure === true) return noted.at ?? null;
  if (!noted?.at && !terminal.lastSyncAt) return null;
  const passages = db.collection("biometricPassages").where("terminalId", "==", terminal.id).where("schoolId", "==", terminal.schoolId);
  const sureIn = async (query) => (await query.get()).docs.map((doc) => doc.data()).filter(sureTime);
  if (noted?.at && (await sureIn(passages.where("receivedAt", "==", noted.at))).length) return noted.at;
  const sure = await sureIn(passages);
  return sure.map((passage) => passage.receivedAt).filter((at) => typeof at === "string").sort()[0] ?? (sure.length ? noted?.at ?? null : null);
}

/** { connected, since } : since = jour (AAAA-MM-JJ, heure de l'école) du premier envoi. */
export async function readAttendanceConnection({ db, schoolId, timeZone }) {
  const [terminals, keys] = await Promise.all([
    db.collection("biometricTerminals").where("schoolId", "==", schoolId).get(),
    db.collection("biometricTerminalKeys").where("schoolId", "==", schoolId).get(),
  ]);
  const withKey = new Set(keys.docs.map((doc) => doc.data()).filter((key) => key.status === "active").map((key) => key.terminalId));
  const all = terminals.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
  const active = all.filter((terminal) => terminal.status !== "disabled" && !terminal.replacedByTerminalId && withKey.has(terminal.id));
  const firstSends = new Map(await Promise.all(active.map(async (terminal) => [terminal.id, await firstSyncOf(db, terminal)])));
  const connected = active.filter((terminal) => firstSends.get(terminal.id));
  if (!connected.length) return { ...NOT_CONNECTED };
  // Un terminal remplacé transmet son premier envoi à celui qui le remplace : l'historique reste compté.
  const chain = new Set(connected.map((terminal) => terminal.id));
  for (let size = -1; size !== chain.size;) {
    size = chain.size;
    for (const terminal of all) if (terminal.replacedByTerminalId && chain.has(terminal.replacedByTerminalId)) chain.add(terminal.id);
  }
  const replaced = await Promise.all(all.filter((terminal) => chain.has(terminal.id) && !firstSends.has(terminal.id)).map((terminal) => firstSyncOf(db, terminal)));
  const first = [...connected.map((terminal) => firstSends.get(terminal.id)), ...replaced].filter(Boolean).sort()[0];
  return { connected: true, since: localDay(first, timeZone) };
}
