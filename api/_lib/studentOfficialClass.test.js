// 19/12/2026 (demande de Pacifique) : un élève n'est placé QUE dans une classe qui existe vraiment — nom officiel
// (CLASSES), option des Humanités qui correspond à la classe choisie — jamais « 1ère Sciences », « 4ème Commerciale »
// ni un nom inventé (cas des 3 élèves de C.S LUMBULA créés le 31/10/2026). Contrôle à l'inscription et au
// changement de classe seulement : un élève déjà mal placé n'est pas bloqué pour le reste.
import { describe, expect, it } from "vitest";
import { saveManualStudent } from "./manualStudentSave.js";
import { officialClassPlacementError } from "../../src/utils/studentPlacement.js";

const admin = { uid: "admin-a", role: "school_admin", schoolId: "school-a" };
const secretary = { uid: "sec-a", role: "secretary", schoolId: "school-a" };
const scope = { schoolId: "school-a", schoolYearId: "year-a", active: true };
const H1 = "school-a__year-a__1ere-humanite";
const SCIENCES = `${H1}::sciences`;
const H2 = "school-a__year-a__2eme-humanite";
const H4 = "school-a__year-a__4eme-humanite";
const HOTEL = `${H2}::hotellerie`;

function fixture(extra = []) {
  const rows = new Map([
    ["users/admin-a", { role: "school_admin", schoolId: "school-a", active: true, name: "Admin A" }],
    ["users/sec-a", { role: "secretary", schoolId: "school-a", active: true, name: "Secrétaire A" }],
    ["users/cash-a", { role: "cashier", schoolId: "school-a", active: true, name: "Caissier A" }],
    ["schools/school-a", { status: "active", activeSchoolYearId: "year-a", schoolOptions: ["Coupe et Couture", "Littéraire"] }],
    ["schoolYears/year-a", { name: "2026-2027", schoolId: "school-a", status: "active" }],
    // Arbre à 2 étages : 7ème CTEB → A, B.
    ["classes/prim3", { ...scope, name: "3ème Primaire", section: "Primaire" }],
    [`classes/${H1}`, { ...scope, name: "1ère Humanité", section: "Secondaire" }],
    // Ancienne fiche d'option sans classe parent (comme chez C.S LUMBULA) : nom « 1ère Sciences ».
    [`classes/${SCIENCES}`, { ...scope, name: "1ère Sciences", section: "Secondaire" }],
    [`classes/${H2}`, { ...scope, name: "2ème Humanité", section: "Secondaire" }],
    [`classes/${H4}::commerciale`, { ...scope, name: "4ème Commerciale", section: "Secondaire" }],
    // Ancienne fiche d'option d'une autre école (LTP Ngaliema) : nom « 2ème Hôtellerie ».
    [`classes/${HOTEL}`, { ...scope, name: "2ème Hôtellerie", section: "Secondaire" }],
    ...extra,
  ]);
  const snapshot = (path) => ({ id: path.split("/").at(-1), ref: { path }, exists: rows.has(path), data: () => structuredClone(rows.get(path)) });
  const updates = [];
  const db = {
    doc: (path) => ({ path, get: async () => snapshot(path) }),
    collection: (collection) => {
      const filters = [];
      const query = { where(field, op, value) { filters.push([field, op, value]); return query; }, select() { return query; }, limit() { return query; }, collection, filters };
      return query;
    },
    runTransaction: async (callback) => {
      const writes = [];
      const result = await callback({
        get: async (ref) => ref.path ? snapshot(ref.path) : { docs: [...rows.keys()].filter((path) => path.startsWith(`${ref.collection}/`))
          .filter((path) => ref.filters.every(([field, op, value]) => { const v = rows.get(path)?.[field]; return op === ">=" ? v >= value : op === "<" ? v < value : op === "in" ? value.includes(v) : v === value; })).map(snapshot) },
        set: (ref, data) => writes.push([ref.path, data]), create: (ref, data) => writes.push([ref.path, data]), delete: (ref) => writes.push([ref.path, null]),
        update: (ref, data) => { updates.push([ref.path, data]); writes.push([ref.path, { ...rows.get(ref.path), ...data }]); },
      });
      for (const [path, data] of writes) { if (data) rows.set(path, data); else rows.delete(path); }
      return result;
    },
  };
  return { db, rows, updates };
}


const id = (letter) => `student-${letter.repeat(32)}`;
const pupil = (letter, extra = {}) => ({ id: id(letter), schoolId: "school-a", schoolYearId: "year-a", nom: `NOM${letter.toUpperCase()}`, postnom: "Post", prenom: "Prénom", sexe: "F", status: "ACTIVE", section: "Secondaire", ...extra });
const create = (db, student, caller = admin) => saveManualStudent({ db, caller, body: { intent: "create", student } });

describe("seulement une classe officielle à l'inscription", () => {
  it("refuse « 1ère Sciences » (ancienne fiche d'option), même si la fiche de classe existe", async () => {
    const { db, rows } = fixture();
    await expect(create(db, pupil("a", { classId: SCIENCES, className: "1ère Sciences" })))
      .rejects.toMatchObject({ statusCode: 400, code: "unknown-class", message: "La classe « 1ère Sciences » n'existe pas. Choisissez une classe de la liste, puis son option." });
    expect([...rows.keys()].some((path) => path.startsWith("students/"))).toBe(false);
  });

  it("refuse « 4ème Commerciale » et un nom inventé", async () => {
    const { db } = fixture();
    await expect(create(db, pupil("b", { classId: `${H4}::commerciale`, className: "4ème Commerciale" }))).rejects.toMatchObject({ code: "unknown-class" });
    await expect(create(db, pupil("c", { classId: "prim3", className: "3ème Primaire bis", section: "Primaire" }), secretary))
      .rejects.toMatchObject({ code: "unknown-class", message: "La classe « 3ème Primaire bis » n'existe pas. Choisissez une classe de la liste." });
    await expect(create(db, pupil("d", { className: "Classe inventée" }))).rejects.toMatchObject({ code: "unknown-class" });
  });

  it("accepte « 1ère Humanité » + option Sciences et « 3ème Primaire »", async () => {
    const { db } = fixture();
    const { student } = await create(db, pupil("e", { classId: SCIENCES, className: "1ère Humanité", option: "Sciences", classOptionKey: SCIENCES }));
    expect(student).toMatchObject({ className: "1ère Humanité", option: "Sciences", classOptionKey: SCIENCES });
    await expect(create(db, pupil("f", { classId: H1, className: "1ère Humanité", option: "Sciences", classOptionKey: SCIENCES }))).resolves.toBeTruthy();
    await expect(create(db, pupil("g", { classId: "prim3", className: "3ème Primaire", section: "Primaire" }), secretary)).resolves.toBeTruthy();
  });

  it("en Humanités, l'option doit correspondre à la classe ou à la clé d'option choisie", async () => {
    const { db } = fixture();
    await expect(create(db, pupil("h", { classId: SCIENCES, className: "1ère Humanité", option: "Littéraire" })))
      .rejects.toMatchObject({ code: "option-mismatch" });
    await expect(create(db, pupil("i", { classId: H1, className: "1ère Humanité", option: "Littéraire", classOptionKey: SCIENCES })))
      .rejects.toMatchObject({ code: "option-mismatch" });
    // Sans option : c'est toujours l'ancienne règle « Choisissez l'option » qui répond.
    await expect(create(db, pupil("j", { classId: H2, className: "2ème Humanité" }))).rejects.toMatchObject({ code: "placement-required" });
  });

  it("un élève déjà mal placé n'est pas bloqué pour le reste, mais ne peut pas être (re)placé dans un faux nom", async () => {
    const old = { ...pupil("k", { classId: SCIENCES, className: "1ère Sciences" }), matricule: "ACD-27-0186" };
    const { db } = fixture([[`students/${id("k")}`, old]]);
    await expect(saveManualStudent({ db, caller: admin, body: { intent: "update", student: { ...old, phone: "0990000000" } } })).resolves.toBeTruthy();
    const { db: other } = fixture([[`students/${id("k")}`, { ...old, classId: H2, className: "2ème Humanité", option: "Commerciale et Gestion" }]]);
    await expect(saveManualStudent({ db: other, caller: admin, body: { intent: "update", student: { ...old } } })).rejects.toMatchObject({ code: "unknown-class" });
  });
});

describe("ancienne fiche d'option « 2ème Hôtellerie » (19/12/2026)", () => {
  it("accepte « 2ème Humanité » + Hôtellerie rattaché à cette fiche (même niveau, même option)", async () => {
    const { db } = fixture();
    const { student } = await create(db, pupil("l", { classId: HOTEL, className: "2ème Humanité", option: "Hôtellerie", classOptionKey: HOTEL }));
    expect(student).toMatchObject({ className: "2ème Humanité", option: "Hôtellerie", classId: HOTEL });
  });

  it("refuse un niveau différent (« 1ère Humanité » + Hôtellerie sur la fiche de 2ème) et une autre option", async () => {
    const { db } = fixture();
    await expect(create(db, pupil("m", { classId: HOTEL, className: "1ère Humanité", option: "Hôtellerie", classOptionKey: HOTEL })))
      .rejects.toMatchObject({ code: "option-mismatch" });
    await expect(create(db, pupil("n", { classId: HOTEL, className: "2ème Humanité", option: "Sciences" })))
      .rejects.toMatchObject({ code: "option-mismatch" });
    // Le nom de l'ancienne fiche n'est jamais un nom de classe accepté.
    await expect(create(db, pupil("o", { classId: HOTEL, className: "2ème Hôtellerie", option: "Hôtellerie" }))).rejects.toMatchObject({ code: "unknown-class" });
  });

  it("identifiant de classe sans niveau reconnaissable : seule l'option est comparée", () => {
    expect(officialClassPlacementError({ className: "3ème Humanité", option: "Littéraire", classOptionKey: "Xy7Rq2::litteraire" })).toBeNull();
    expect(officialClassPlacementError({ className: "3ème Humanité", option: "Littéraire", classOptionKey: "Xy7Rq2::sciences" })?.code).toBe("option-mismatch");
  });
});

describe("règle partagée officialClassPlacementError", () => {
  it("noms officiels seulement, exactement", () => {
    expect(officialClassPlacementError({ className: "1ère Sciences" })?.code).toBe("unknown-class");
    expect(officialClassPlacementError({ className: "4ème Commerciale" })?.code).toBe("unknown-class");
    expect(officialClassPlacementError({ className: "1ère humanité" })?.code).toBe("unknown-class");
    expect(officialClassPlacementError({ className: "" })?.code).toBe("unknown-class");
    expect(officialClassPlacementError({ className: "3ème Primaire" })).toBeNull();
    expect(officialClassPlacementError({ className: "1ère Humanité", option: "Sciences", classOptionKey: SCIENCES })).toBeNull();
    expect(officialClassPlacementError({ className: "2ème Humanité", option: "Commerciale et Gestion", classOptionKey: `${H2}::commerciale et gestion` })).toBeNull();
    expect(officialClassPlacementError({ className: "2ème Humanité", option: "Commerciale et Gestion", classOptionKey: `${H2}::litteraire` })?.code).toBe("option-mismatch");
  });
});
