// 24/12/2026 (Pacifique) : présences et absences SEULEMENT pour une école réellement connectée à un terminal.
// École connectée = au moins un terminal actif avec une clé active, ET au moins un envoi de ce terminal déjà reçu.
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

/** Premier envoi reçu de ce terminal pour SON école actuelle : noté sur sa fiche, sinon lu sur ses passages ; null = aucun. */
export async function firstSyncOf(db, terminal) {
  if (terminal.firstSync?.schoolId === terminal.schoolId && terminal.firstSync.at) {
    // T1 (Pacifique, 25/12/2026) : une note écrite par un simple message d'état ne suffit pas, il faut un VRAI passage reçu.
    const real = await db.collection("biometricPassages").where("terminalId", "==", terminal.id).where("schoolId", "==", terminal.schoolId).limit(1).get();
    return real.docs.length ? terminal.firstSync.at : null;
  }
  if (!terminal.lastSyncAt) return null;
  const passages = await db.collection("biometricPassages").where("terminalId", "==", terminal.id).get();
  return passages.docs.map((doc) => doc.data()).filter((passage) => passage.schoolId === terminal.schoolId && typeof passage.receivedAt === "string")
    .map((passage) => passage.receivedAt).sort()[0] ?? null;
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
