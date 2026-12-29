// UN SEUL message par parent, même avec plusieurs enfants (Pacifique, 26/12/2026) : commun au verdict des présences et au départ
// anticipé. Chaque compte de parent reçoit le sien, écrit par le serveur seulement ; l'alerte du téléphone part de ce message.
import { createHash } from "node:crypto";

const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const chunks = (values, size) => Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, index * size + size));
const active = (user) => user.status !== "inactive" && user.status !== "archived" && user.active !== false && !user.archivedAt;
/** Au-delà, toute la liste de l'école est lue en une fois. */
const ONE_BY_ONE = 20;

/**
 * Familles de ces élèves : [{ parentId, userIds, students }]. L'élève et la fiche du parent doivent se désigner l'un l'autre, dans
 * la même école. Parent sans compte : absent de la liste.
 */
export async function familiesOf({ db, schoolId, students }) {
  const byParent = new Map();
  for (const student of students) if (student.schoolId === schoolId && typeof student.parentId === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(student.parentId)) byParent.set(student.parentId, [...(byParent.get(student.parentId) ?? []), student]);
  const ids = [...byParent.keys()], few = ids.length <= ONE_BY_ONE;
  const accounts = () => db.collection("users").where("schoolId", "==", schoolId).where("role", "==", "parent");
  const [parents, users] = few
    ? await Promise.all([Promise.all(ids.map(async (id) => { const found = await db.doc(`parents/${id}`).get(); return found.exists ? { ...found.data(), id } : null; })), Promise.all(ids.map((id) => accounts().where("parentId", "==", id).get().then(rowsOf))).then((lists) => lists.flat())])
    : await Promise.all([db.collection("parents").where("schoolId", "==", schoolId).get().then(rowsOf), accounts().get().then(rowsOf)]);
  const known = new Map(parents.filter((parent) => parent?.schoolId === schoolId && parent.status !== "inactive").map((parent) => [parent.id, parent]));
  return ids.flatMap((parentId) => {
    const linked = byParent.get(parentId).filter((student) => known.get(parentId)?.studentIds?.includes(student.id)), userIds = users.filter((user) => user.parentId === parentId && active(user)).map((user) => user.id);
    return linked.length && userIds.length ? [{ parentId, userIds, students: linked }] : [];
  });
}

/** Prénom affiché au parent ; jamais un texte vide. */
export const firstNameOf = (student) => String(student.prenom ?? "").trim() || [student.nom, student.postnom].filter(Boolean).join(" ") || "Votre enfant";

/**
 * Écrit les messages. notices : [{ userId, studentIds?, title, body, pushBody?, extra? }] ; key : ce qui rend le message
 * unique ce jour-là pour ce compte. Jamais la fiche du parent : l'autre compte de la famille verrait ce message en plus du sien (le même appel deux fois ne crée jamais deux messages). sendBefore : plus d'alerte après.
 */
export async function writePresenceNotices({ db, schoolId, yearId, event, date, notices, sendBefore = null, nowIso }) {
  const rows = notices.map(({ userId, key = "", title, body, pushBody, studentIds, extra }) => {
    const id = `presence-${event}-${createHash("sha256").update([schoolId, userId, date, key, ...(studentIds ?? [])].join("\0")).digest("hex").slice(0, 32)}`;
    return { id, schoolId, schoolYearId: yearId, recipientUserId: userId, ...(studentIds ? { studentIds } : {}), ...(studentIds?.length === 1 ? { studentId: studentIds[0] } : {}),
      type: "attendance", event, attendanceDate: date, destination: "/dashboard", title, body, ...(pushBody ? { pushBody } : {}), ...(sendBefore ? { sendBefore } : {}), ...extra, createdAt: nowIso, read: false };
  });
  let written = 0;
  for (const group of chunks(rows, 400)) {
    const fresh = (await Promise.all(group.map(async (row) => ((await db.doc(`notifications/${row.id}`).get()).exists ? null : row)))).filter(Boolean);
    if (!fresh.length) continue;
    const batch = db.batch();
    for (const row of fresh) batch.set(db.doc(`notifications/${row.id}`), row);
    await batch.commit();
    written += fresh.length;
  }
  return written;
}
