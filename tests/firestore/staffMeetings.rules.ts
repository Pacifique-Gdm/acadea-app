// Réunions à une date et une heure (F2) : l'espace « staffMeetings » est fermé à tous les comptes.
// Seul le serveur le lit et l'écrit ; il vérifie l'école, le rôle et les sections.
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RULES = readFileSync("firestore.rules", "utf8");
const CLOSED_LINE = "match /staffMeetings/{meetingId} { allow read, write: if false; }";
let environment: RulesTestEnvironment;
const seed = (path: string, data: Record<string, unknown>) =>
  environment.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

const meeting = (schoolId: string, id = `meeting-${schoolId}`) => ({
  id, schoolId, schoolYearId: `year-${schoolId}`, title: "Réunion fictive", date: "2027-01-05", startTime: "13:00", endTime: "14:30",
  place: "Salle fictive", sections: ["Secondaire"], teacherUserIds: ["convoque"], status: "planned", version: 1,
  createdBy: { uid: "directeur", name: "Directeur fictif", function: "Directeur des études" }, createdAt: "2026-12-28T10:00:00.000Z",
});

type Account = { uid: string; label: string; role: string; schoolId?: string; claims?: Record<string, string>; profile?: Record<string, unknown> };
const inSchool = (uid: string, label: string, role: string, profile: Record<string, unknown> = {}, claims: Record<string, string> = {}): Account =>
  ({ uid, label, role, schoolId: "school-a", profile, claims });
const ACCOUNTS: Account[] = [
  inSchool("directeur", "Directeur des études de toute l'école", "study_director", { sectionIds: ["CTEB", "Secondaire"], studyFunction: "director_of_studies" }),
  inSchool("prefet", "Préfet d'études d'une section", "study_director", { sectionIds: ["Secondaire"], studyFunction: "prefect_of_studies" }),
  inSchool("convoque", "Enseignant convoqué", "teacher"),
  inSchool("non-convoque", "Enseignant non convoqué", "teacher"),
  inSchool("administrateur", "Administrateur", "school_admin"),
  inSchool("secretaire", "Secrétaire", "secretary"),
  inSchool("caissier", "Caissier", "cashier"),
  inSchool("discipline", "Directeur de discipline", "discipline_director", { sectionIds: ["CTEB", "Secondaire"] }),
  inSchool("conseiller-p", "Conseiller pédagogique", "pedagogical_advisor", { sectionIds: ["Secondaire"] }),
  inSchool("conseiller-o", "Conseiller d'orientation", "orientation_advisor", { sectionIds: ["Secondaire"] }),
  inSchool("parent", "Parent", "parent", { parentId: "parent-a" }, { parentId: "parent-a" }),
  { uid: "directeur-b", label: "Directeur des études d'une autre école", role: "study_director", schoolId: "school-b", profile: { sectionIds: ["CTEB", "Secondaire"] } },
  { uid: "coordination", label: "Coordination", role: "coordination_admin", claims: { coordinationId: "coordination-a" }, profile: { coordinationId: "coordination-a" } },
  { uid: "sous-coordination", label: "Sous-coordination", role: "sub_coordination_admin", claims: { coordinationId: "coordination-a", subCoordinationId: "sous-a" }, profile: { coordinationId: "coordination-a", subCoordinationId: "sous-a" } },
  { uid: "super", label: "Super administrateur", role: "super_admin" },
];
const database = ({ uid, role, schoolId, claims }: Account) =>
  environment.authenticatedContext(uid, { role, ...(schoolId ? { schoolId } : {}), ...claims }).firestore();

async function expectClosed(db: ReturnType<typeof database>) {
  const meetings = collection(db, "staffMeetings");
  for (const schoolId of ["school-a", "school-b"]) {
    await assertFails(getDoc(doc(db, "staffMeetings", `meeting-${schoolId}`)));
    await assertFails(getDocs(query(meetings, where("schoolId", "==", schoolId))));
    await assertFails(setDoc(doc(db, "staffMeetings", `nouvelle-${schoolId}`), meeting(schoolId, `nouvelle-${schoolId}`)));
    await assertFails(updateDoc(doc(db, "staffMeetings", `meeting-${schoolId}`), { status: "cancelled" }));
    await assertFails(deleteDoc(doc(db, "staffMeetings", `meeting-${schoolId}`)));
  }
  await assertFails(getDocs(meetings));
  await assertFails(getDocs(query(meetings, where("schoolId", "==", "school-a"), where("teacherUserIds", "array-contains", "convoque"))));
}

describe("staffMeetings : fermé à tous les comptes, serveur seulement", () => {
  beforeAll(async () => {
    environment = await initializeTestEnvironment({ projectId: "demo-staff-meetings", firestore: { rules: RULES } });
    await environment.clearFirestore();
    for (const schoolId of ["school-a", "school-b"]) {
      await seed(`schools/${schoolId}`, { id: schoolId, status: "active", schoolType: "CTEB et Secondaire", activeSchoolYearId: `year-${schoolId}`, coordinationId: "coordination-a" });
      await seed(`schoolYears/year-${schoolId}`, { id: `year-${schoolId}`, schoolId, status: "active" });
      await seed(`staffMeetings/meeting-${schoolId}`, meeting(schoolId));
    }
    for (const { uid, role, schoolId, profile } of ACCOUNTS) {
      await seed(`users/${uid}`, { id: uid, role, ...(schoolId ? { schoolId } : {}), status: "active", active: true, ...profile });
    }
  }, 60_000);
  afterAll(async () => environment?.cleanup(), 30_000);

  for (const account of ACCOUNTS) {
    it(`${account.label} : ni lecture, ni ajout, ni modification, ni suppression directe`, async () => {
      const db = database(account);
      // Preuve que le compte de l'essai est bien reconnu : il lit son propre profil.
      await assertSucceeds(getDoc(doc(db, "users", account.uid)));
      await expectClosed(db);
    }, 30_000);
  }

  it("sans connexion : tout est refusé", async () => {
    await expectClosed(environment.unauthenticatedContext().firestore() as ReturnType<typeof database>);
  }, 30_000);

  it("après tous ces refus, les deux réunions sont intactes et aucune n'a été ajoutée", async () => {
    await environment.withSecurityRulesDisabled(async (context) => {
      const rows = (await getDocs(collection(context.firestore(), "staffMeetings"))).docs.map((row) => row.data());
      expect(rows).toEqual([meeting("school-a"), meeting("school-b")]);
    });
  });

  // Les notifications gardent leurs règles : celle d'un enseignant est lisible par d'autres rôles de son école.
  // Le texte d'une notification de réunion ne doit donc porter ni le titre, ni le lieu, ni un nom.
  it("notification d'une réunion : l'enseignant convoqué la lit, un autre enseignant et une autre école non ; Administrateur, Caissier et Secrétaire peuvent la lire", async () => {
    await seed("notifications/reunion", { id: "reunion", schoolId: "school-a", schoolYearId: "year-school-a", recipientRole: "school", recipientUserId: "convoque", type: "staff_meeting", title: "Réunion", body: "Nouvelle réunion : ouvrez « Mes réunions ».", read: false });
    const readBy = (uid: string) => getDoc(doc(database(ACCOUNTS.find((account) => account.uid === uid)!), "notifications", "reunion"));
    for (const uid of ["convoque", "administrateur", "caissier", "secretaire"]) await assertSucceeds(readBy(uid));
    for (const uid of ["non-convoque", "directeur-b", "parent", "super"]) await assertFails(readBy(uid));
  }, 30_000);

  // Contre-épreuves, chacune dans une base locale à part.
  async function withRules<T>(projectId: string, line: string, check: (db: ReturnType<typeof database>) => Promise<T>) {
    expect(RULES.split(CLOSED_LINE)).toHaveLength(2);
    const other = await initializeTestEnvironment({ projectId, firestore: { rules: RULES.replace(CLOSED_LINE, line) } });
    try {
      await other.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
        await setDoc(doc(db, "schools/school-a"), { id: "school-a", status: "active" });
        await setDoc(doc(db, "users/directeur"), { id: "directeur", role: "study_director", schoolId: "school-a", status: "active", active: true, sectionIds: ["Secondaire"] });
        await setDoc(doc(db, "staffMeetings/meeting-school-a"), meeting("school-a"));
      });
      return await check(other.authenticatedContext("directeur", { role: "study_director", schoolId: "school-a" }).firestore());
    } finally {
      await other.cleanup();
    }
  }

  it("contre-épreuve : sans cette ligne, la règle générale « tout refuser » ferme déjà l'espace", async () => {
    await withRules("demo-staff-meetings-sans-ligne", "", async (db) => {
      await assertSucceeds(getDoc(doc(db, "users", "directeur")));
      await expectClosed(db);
    });
  }, 30_000);

  it("contre-épreuve : une règle trop ouverte serait bien vue par cet essai", async () => {
    await withRules("demo-staff-meetings-ouverte", "match /staffMeetings/{meetingId} { allow read: if signedIn() && resource.data.schoolId == tenantSchoolId(); }", async (db) => {
      await assertSucceeds(getDoc(doc(db, "staffMeetings", "meeting-school-a")));
      await expect(expectClosed(db)).rejects.toThrow();
    });
  }, 30_000);
});
