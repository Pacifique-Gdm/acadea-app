// Lot A — essai du BLOC 1 sur le SITE D'ESSAI UNIQUEMENT (acadea-staging). LANCÉ PAR LA SESSION MÈRE, après la
// publication des 5 fonctions et de la règle de lecture sur le site d'essai.
//   npx tsx scripts/lotASummaryTrial.ts preparer [--ecoles=20]   écoles fictives étiquetées (élèves de 4 sections, frais, réductions,
//                                                               paiements en centimes, CDF et USD, anciens élèves, dépenses, entrées)
//   npx tsx scripts/lotASummaryTrial.ts comparer                 attend les fonctions, puis compare CHAQUE école au centime
//                                                               (résumé tenu par les fonctions ↔ calcul actuel du Dashboard),
//                                                               vérifie qu'aucune fiche existante n'a été modifiée et les droits de lecture
//   npx tsx scripts/lotASummaryTrial.ts charge [--ecoles=200]    même chose en charge : 200 écoles écrites d'un coup ; délai et justesse
//   npx tsx scripts/lotASummaryTrial.ts en-direct                remplissage (bloc 2) de 3 écoles PENDANT que 30 paiements arrivent : ni perdu ni compté 2 fois
//   npx tsx scripts/lotASummaryTrial.ts anciennes                fiches anciennes ou mal écrites : aucune fonction ne plante, école « à vérifier »,
//                                                               puis juste au centime une fois les fiches retirées
//   npx tsx scripts/lotASummaryTrial.ts effacer                  TOUJOURS, même après un échec (résumés compris)
// Variables : ACADEA_SOCIAL_STAGING=YES GOOGLE_CLOUD_PROJECT=acadea-staging ACADEA_STAGING_ACCESS_TOKEN=$(gcloud auth print-access-token)
import { randomUUID } from "node:crypto";
import { Timestamp } from "@google-cloud/firestore";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
// @ts-expect-error -- modules .mjs des recettes existantes (sans déclaration de types)
import { guard, services, projectId } from "./socialFinanceStagingFixture.mjs";
// @ts-expect-error -- idem
import { purgeStagingFixture, fixtureLeftovers } from "./stagingFixturePurge.mjs";
import type { Firestore } from "@google-cloud/firestore";
import { SUMMARY_PATHS } from "../functions/src/summaries/summaryMath";
import { summaryCore } from "./lotASummaryCore";
import type { School, SchoolYear } from "../src/types";

const [phase, ...flags] = process.argv.slice(2);
if (!["preparer", "comparer", "charge", "en-direct", "anciennes", "effacer"].includes(phase ?? "")) throw new Error("Usage : preparer [--ecoles=20] | comparer | charge [--ecoles=200] | en-direct | anciennes | effacer");
const count = Number(flags.find((flag) => flag.startsWith("--ecoles="))?.split("=")[1] ?? (phase === "charge" ? 200 : 20));
guard();
if (projectId !== "acadea-staging" || process.env.GOOGLE_CLOUD_PROJECT !== "acadea-staging") throw new Error("Refusé : projet autre que acadea-staging.");
const out = "diagnostics/lot-a-essai";
const manifestPath = `${out}/manifeste.json`;
mkdirSync(out, { recursive: true });
const origin = "https://acadea-staging.vercel.app";
const s = services() as { db: Firestore; auth: { createUser(u: object): Promise<unknown>; setCustomUserClaims(uid: string, c: object): Promise<void>; updateUser(uid: string, u: object): Promise<unknown> }; bucket: unknown; close(): Promise<void> };
const ok = (name: string, condition: boolean, detail = "") => {
  if (!condition) throw new Error(`ÉCHEC — ${name}${detail ? ` : ${detail}` : ""}`);
  console.log(`OK — ${name}`);
};
type Manifest = { projectId: string; tag: string; schools: string[]; users: { uid: string; email: string; role: string; schoolId?: string; coordinationId?: string }[]; coordinationId: string; createdAt: string; retired: boolean; loadSchools?: string[] };
const readManifest = (): Manifest => JSON.parse(readFileSync(manifestPath, "utf8"));

function random(seed: number) {
  let state = seed >>> 0;
  return () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const CLASSES = ["2ème Maternelle", "3ème Primaire", "6ème Primaire", "7ème CTEB", "4ème Humanités", "2ème Humanités"];
const OPTIONS = ["", "Scientifique", "Commerciale et Gestion"];
const FEES = ["Minerval", "Frais de bus", "Assurance", "Frais d'examen"];
const DAYS = ["2026-09-02", "2026-09-15", "2026-10-01", "2026-10-20", "2026-11-05"];

/** Documents d'une école fictive (même variété que le test d'égalité permanent). */
function schoolDocuments(tag: string, index: number, students: number) {
  const rnd = random(index + 1);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(rnd() * items.length)]!;
  const cents = (max: number) => Math.round(rnd() * max * 100) / 100;
  const docs: { path: string; data: Record<string, unknown> }[] = [];
  const add = (collection: string, id: string, data: Record<string, unknown>) => docs.push({ path: `${collection}/${id}`, data: { id, fixtureId: tag, ...data } });
  const school = `${tag}-s${String(index).padStart(3, "0")}`, year = `${school}-y`;
  const currency = pick(["CDF", "USD"] as const);
  add("schools", school, { name: `École fictive Lot A ${index}`, status: "active", currency, activeSchoolYearId: year, schoolOptions: [], schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"], subscriptionStatus: "active", subscriptionPlan: "premium" });
  add("schoolYears", year, { schoolId: school, name: "2026-2027", status: "active", currency, startsAt: "2026-09-01", endsAt: "2099-07-31" });
  const fees = Array.from({ length: 5 }, (_, f) => {
    const className = pick(CLASSES); const option = className.includes("Humanité") ? pick(OPTIONS) : "";
    const id = `${school}-f${f}`;
    add("feeTypes", id, { schoolId: school, schoolYearId: year, name: pick(FEES), amount: cents(300), ...(rnd() < 0.25 ? {} : option ? { className, classOptionKey: `${className}::option::${option}` } : { className }) });
    return { id, amount: docs.at(-1)!.data.amount as number };
  });
  for (let e = 0; e < students; e += 1) {
    const id = `${school}-e${e}`; const className = pick(CLASSES); const supportFee = pick(fees);
    add("students", id, {
      schoolId: school, schoolYearId: year, nom: "FICTIF", postnom: "LOT A", prenom: `Élève ${e}`, matricule: `LA-${index}-${e}`, className,
      ...(className.includes("Humanité") && rnd() < 0.6 ? { option: pick(OPTIONS.slice(1)) } : {}), sexe: pick(["F", "M"]), status: rnd() < 0.9 ? "ACTIVE" : "EXITED", birthDate: "2015-01-01",
      ...(rnd() < 0.6 ? { parentId: `${school}-parent-${Math.floor(rnd() * 4)}` } : {}),
      ...(rnd() < 0.3 ? { financialSupport: { d1: { id: "d1", schoolYearId: year, thirdPartyName: "", lines: { [supportFee.id]: { reductionMinor: Math.floor(Math.round(supportFee.amount * 100) * rnd()), commitmentMinor: 0 } } } } } : {}),
    });
    for (let p = 0; p < Math.floor(rnd() * 4); p += 1) {
      const former = rnd() < 0.1;
      add("payments", `${id}-p${p}`, { schoolId: school, studentId: id, feeTypeId: pick(fees).id, schoolYearId: year, ...(former ? { formerStudent: true } : {}),
        currency: rnd() < 0.85 ? currency : currency === "CDF" ? "USD" : "CDF", amount: cents(200), paidAt: `${pick(DAYS)}T10:00:00.000Z`, cashierName: "Caissier fictif", receiptNumber: `LA-${index}-${e}-${p}` });
    }
  }
  for (let x = 0; x < 3; x += 1) {
    add("expenses", `${school}-x${x}`, { schoolId: school, schoolYearId: year, amount: cents(90), currency, category: "Fournitures", description: "Dépense fictive", spentAt: `${pick(DAYS)}T08:00:00.000Z`, createdAt: "2026-10-01T08:00:00.000Z", cashierName: "Caissier fictif" });
    add("cashInflows", `${school}-i${x}`, { schoolId: school, schoolYearId: year, amount: cents(90), currency, category: "Don", entryDate: pick(DAYS), source: "Fictif", paymentMethod: "Espèces", description: "Entrée fictive", createdAt: "2026-10-01T08:00:00.000Z" });
  }
  return { school, docs };
}

async function writeAll(docs: { path: string; data: Record<string, unknown> }[]) {
  for (let start = 0; start < docs.length; start += 400) {
    const batch = s.db.batch();
    for (const row of docs.slice(start, start + 400)) batch.create(s.db.doc(row.path), row.data);
    await batch.commit();
  }
}

/** Attend que les fonctions aient fini : plus aucun résumé des écoles fictives ne bouge pendant 30 s (au plus 15 min). */
async function settle(schools: string[]) {
  const started = Date.now();
  let previous = "", stableSince = Date.now();
  while (Date.now() - started < 15 * 60_000) {
    const stamps: string[] = [];
    for (const school of schools) stamps.push(String((await s.db.doc(`${SUMMARY_PATHS.school}/${school}__${school}-y`).get()).get("updatedAt") ?? ""));
    const current = stamps.join("|");
    if (current !== previous) { previous = current; stableSince = Date.now(); }
    else if (Date.now() - stableSince > 30_000 && stamps.every(Boolean)) return Math.round((stableSince - started) / 1000);
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  throw new Error("Les résumés bougent encore après 15 minutes.");
}

async function sourceTimes(schools: string[]) {
  const rows: string[] = [];
  for (const school of schools) for (const collection of ["students", "payments", "feeTypes", "expenses", "cashInflows"]) {
    for (const doc of (await s.db.collection(collection).where("schoolId", "==", school).get()).docs) rows.push(`${doc.ref.path}@${doc.updateTime.toMillis()}`);
  }
  return rows.sort();
}

/** Droits : l'administrateur fictif lit le résumé de son école ; le Super admin fictif et une autre école, jamais. */
async function checkReadRights(m: Manifest) {
  const home = await (await fetch(origin)).text();
  const asset = home.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1];
  const bundle = asset ? await (await fetch(origin + asset)).text() : "";
  ok("Site relié à acadea-staging (pas à la production)", bundle.includes("acadea-staging") && !bundle.includes("acadea-production.firebaseapp.com"));
  const apiKey = process.env.STAGING_FIREBASE_API_KEY || bundle.match(/AIza[0-9A-Za-z_-]{35}/)?.[0];
  const password = "Ephemere-" + randomUUID() + randomUUID();
  const read = async (role: string, summaryId: string) => {
    const user = m.users.find((u) => u.role === role)!;
    await s.auth.updateUser(user.uid, { password });
    const signIn = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: user.email, password, returnSecureToken: true }) });
    const token = (await signIn.json() as { idToken: string }).idToken;
    return (await fetch(`https://firestore.googleapis.com/v1/projects/acadea-staging/databases/(default)/documents/${SUMMARY_PATHS.school}/${summaryId}`, { headers: { Authorization: `Bearer ${token}` } })).status;
  };
  const own = `${m.schools[0]}__${m.schools[0]}-y`, other = `${m.schools[1]}__${m.schools[1]}-y`;
  ok("Administrateur de l'école : lit SON résumé", await read("school_admin", own) === 200);
  ok("Administrateur de l'école : refusé sur une autre école", await read("school_admin", other) === 403);
  ok("Coordination : lit le résumé de son école", await read("coordination_admin", own) === 200);
  ok("Super admin : REFUSÉ (aucune donnée financière)", await read("super_admin", own) === 403);
}

const report: Record<string, unknown> = { phase, at: new Date().toISOString() };
try {
  if (phase === "preparer") {
    if (existsSync(manifestPath) && !readManifest().retired) throw new Error("Un essai précédent n'est pas effacé : lancez d'abord « effacer ».");
    const tag = `e2e-lotaessai-${randomUUID().replaceAll("-", "")}`;
    const built = Array.from({ length: count }, (_, index) => schoolDocuments(tag, index, 14));
    const coordinationId = `${tag}-coord`;
    const users = [
      { uid: `${tag}-school_admin`, email: `${tag}-school_admin@example.invalid`, role: "school_admin", schoolId: built[0]!.school },
      { uid: `${tag}-coordination_admin`, email: `${tag}-coordination_admin@example.invalid`, role: "coordination_admin", coordinationId },
      { uid: `${tag}-super_admin`, email: `${tag}-super_admin@example.invalid`, role: "super_admin" },
    ];
    const m: Manifest = { projectId, tag, schools: built.map((row) => row.school), users, coordinationId, createdAt: new Date().toISOString(), retired: false };
    writeFileSync(manifestPath, JSON.stringify(m, null, 2)); // plan écrit AVANT toute écriture
    const extra = [
      { path: `coordinations/${coordinationId}`, data: { id: coordinationId, fixtureId: tag, status: "active", name: "Coordination fictive Lot A", principalCoordinatorUserId: users[1]!.uid } },
      { path: `coordinationSchools/${coordinationId}__${built[0]!.school}`, data: { fixtureId: tag, coordinationId, schoolId: built[0]!.school, active: true } },
      ...users.map((u) => ({ path: `users/${u.uid}`, data: { id: u.uid, fixtureId: tag, role: u.role, ...(u.schoolId ? { schoolId: u.schoolId } : {}), ...(u.coordinationId ? { coordinationId: u.coordinationId } : {}), name: `Compte fictif ${u.role}`, email: u.email, active: true, status: "active" } })),
    ];
    for (const row of extra) if ((await s.db.doc(row.path).get()).exists) throw new Error("Collision de document : arrêt.");
    await writeAll([...built.flatMap((row) => row.docs), ...extra]);
    const password = "Ephemere-" + randomUUID() + randomUUID();
    for (const u of users) {
      await s.auth.createUser({ uid: u.uid, email: u.email, password });
      await s.auth.setCustomUserClaims(u.uid, { role: u.role, ...(u.schoolId ? { schoolId: u.schoolId } : {}), ...(u.coordinationId ? { coordinationId: u.coordinationId } : {}) });
    }
    ok(`${count} écoles fictives étiquetées créées (${built.reduce((n, row) => n + row.docs.length, 0)} fiches)`, true);
    report.tag = tag;
  } else if (phase === "comparer" || phase === "charge") {
    const m = readManifest();
    if (m.retired) throw new Error("Essai déjà effacé.");
    let schools = m.schools;
    if (phase === "charge") {
      const built = Array.from({ length: count }, (_, index) => schoolDocuments(m.tag, 1000 + index, 8));
      m.loadSchools = built.map((row) => row.school);
      writeFileSync(manifestPath, JSON.stringify(m, null, 2));
      const startedAt = Date.now();
      await writeAll(built.flatMap((row) => row.docs));
      report.ecriture = { ecoles: count, fiches: built.reduce((n, row) => n + row.docs.length, 0), secondes: Math.round((Date.now() - startedAt) / 1000) };
      schools = m.loadSchools;
    }
    const before = await sourceTimes(schools);
    report.delaiResumesSecondes = await settle(schools);
    console.log(`Résumés stables ${report.delaiResumesSecondes} s après les écritures.`);
    ok("Aucune fiche existante modifiée par les fonctions (heures de mise à jour identiques)", JSON.stringify(await sourceTimes(schools)) === JSON.stringify(before));
    const core = summaryCore(s.db, { prefix: m.tag });
    const targets = (await core.schools()).filter(({ school }: { school: School; year: SchoolYear }) => schools.includes(school.id));
    ok("Toutes les écoles fictives retrouvées", targets.length === schools.length, `${targets.length}/${schools.length}`);
    const results: Record<string, unknown>[] = [];
    for (const { school, year } of targets) {
      const result = await core.compare(school, year, await core.source(school, year));
      results.push({ ecole: school.id, resultat: result.status, details: result.details });
      if (result.status !== "juste") { report.resultats = results; throw new Error(`ÉCART ou calcul actuel sur ${school.id} : voir ${out}. ARRÊT (condition de Pacifique).`); }
    }
    ok(`${targets.length} écoles : résumé tenu par les fonctions = calcul actuel, au centime, toutes sections et chaque section`, true);
    report.resultats = results;
    if (phase === "comparer") {
      // Le remplissage (bloc 2) refait une école déjà juste sans rien changer.
      const { school, year } = targets[0]!;
      await core.rebuildSchool(school, year, await core.source(school, year));
      ok("Remplissage d'une école déjà juste : toujours juste au centime", (await core.compare(school, year, await core.source(school, year))).status === "juste");
      await checkReadRights(m);
    }
  } else if (phase === "en-direct" || phase === "anciennes") {
    const m = readManifest();
    if (m.retired) throw new Error("Essai déjà effacé.");
    const core = summaryCore(s.db, { prefix: m.tag });
    const all = await core.schools();
    const compareAll = async (ids: string[]) => {
      const rows: { ecole: string; resultat: string; details: unknown[] }[] = [];
      for (const { school, year } of all.filter(({ school }: { school: School }) => ids.includes(school.id))) {
        const result = await core.compare(school, year, await core.source(school, year));
        rows.push({ ecole: school.id, resultat: result.status, details: result.details });
      }
      return rows;
    };
    if (phase === "en-direct") {
      const ids = m.schools.slice(0, 3);
      // Départ de zéro (comme le vrai remplissage) : les résumés de ces 3 écoles fictives sont retirés.
      for (const collection of Object.values(SUMMARY_PATHS)) for (const school of ids) {
        for (const doc of (await s.db.collection(collection).where("schoolId", "==", school).get()).docs) if (school.startsWith(`${m.tag}-`)) await doc.ref.delete();
      }
      const run = Date.now().toString(36); // noms neufs à chaque passage
      const payments = Array.from({ length: 30 }, (_, n) => {
        const school = ids[n % 3]!;
        return { path: `payments/${school}-e${n % 14}-live${run}-${n}`, data: { id: `${school}-e${n % 14}-live${run}-${n}`, fixtureId: m.tag, schoolId: school, studentId: `${school}-e${n % 14}`, feeTypeId: `${school}-f${n % 5}`,
          schoolYearId: `${school}-y`, currency: n % 4 ? "USD" : "CDF", amount: Math.round((n * 7.31 + 0.07) * 100) / 100, paidAt: "2026-11-05T10:00:00.000Z", cashierName: "Caissier fictif", receiptNumber: `LIVE-${run}-${n}` } };
      });
      const writing = (async () => { for (const row of payments) { await s.db.doc(row.path).create(row.data); await new Promise((resolve) => setTimeout(resolve, 300)); } })();
      const rebuilding = Promise.all(all.filter(({ school }: { school: School }) => ids.includes(school.id))
        .map(async ({ school, year }: { school: School; year: SchoolYear }) => core.rebuildSchool(school, year, await core.source(school, year))));
      await Promise.all([writing, rebuilding]);
      report.delaiResumesSecondes = await settle(ids);
      const rows = await compareAll(ids);
      report.resultats = rows;
      ok("Remplissage pendant 30 paiements : 3 écoles justes au centime (aucun paiement perdu ni compté 2 fois)", rows.length === 3 && rows.every((row) => row.resultat === "juste"), JSON.stringify(rows));
    } else {
      const school = m.schools[3]!, year = `${school}-y`;
      const base = { fixtureId: m.tag, schoolId: school, schoolYearId: year, feeTypeId: `${school}-f0`, cashierName: "Caissier fictif" };
      const bad = [
        { path: `payments/${school}-e0-old1`, data: { ...base, studentId: `${school}-e0`, amount: "12.50", currency: "USD", paidAt: "2026-10-01T10:00:00.000Z" } },
        { path: `payments/${school}-e1-old2`, data: { ...base, studentId: `${school}-e1`, currency: "USD", paidAt: "2026-10-01T10:00:00.000Z" } },
        { path: `payments/${school}-e2-old3`, data: { ...base, studentId: `${school}-e2`, amount: 5, currency: "USD", paidAt: Timestamp.fromDate(new Date("2026-10-01T10:00:00Z")) } },
        { path: `payments/${school}-e3-old4`, data: { ...base, studentId: `${school}-e3`, amount: 0, currency: "USD", paidAt: "2026-10-01T10:00:00.000Z" } },
        { path: `payments/${school}-e4-old5`, data: { ...base, studentId: `${school}-e4`, amount: 3, paidAt: "2026-10-01T10:00:00.000Z" } },
        { path: `expenses/${school}-old6`, data: { ...base, amount: "abc", currency: "USD", spentAt: "2026-10-02T08:00:00.000Z", category: "Fournitures" } },
        { path: `expenses/${school}-old7`, data: { ...base, amount: 4, spentAt: "2026-10-02T08:00:00.000Z", category: "Fournitures" } },
      ];
      for (const row of bad) await s.db.doc(row.path).create(row.data);
      await settle([school]);
      const summary = (await s.db.doc(`${SUMMARY_PATHS.school}/${school}__${year}`).get()).data() ?? {};
      const counters = (summary.c ?? {}) as Record<string, number>;
      report.anciennes = { lignesEnErreur: counters[JSON.stringify(["err"])] ?? 0, depensesSansMonnaie: counters[JSON.stringify(["exq"])] ?? 0, marquePermanente: Boolean(summary.aVerifier) };
      ok("Fiches mal écrites mises de côté : 4 lignes « à vérifier » (montant en texte, montant manquant, date Firestore, dépense illisible)", counters[JSON.stringify(["err"])] === 4, JSON.stringify(report.anciennes));
      ok("Ancienne dépense sans monnaie repérée", counters[JSON.stringify(["exq"])] === 1);
      ok("Aucune erreur permanente (aucune marque posée par une fonction en échec)", !summary.aVerifier);
      ok("L'école garde le calcul actuel tant que des fiches sont à vérifier (aucun chiffre deviné)", (await compareAll([school]))[0]?.resultat === "calcul-actuel");
      for (const row of bad) await s.db.doc(row.path).delete();
      await settle([school]);
      const rows = await compareAll([school]);
      report.resultats = rows;
      ok("Fiches retirées : l'école redevient juste au centime", rows[0]?.resultat === "juste", JSON.stringify(rows));
    }
  } else {
    if (!existsSync(manifestPath)) { console.log("Aucun manifeste : rien à effacer."); }
    else {
      const m = readManifest();
      if (!/^e2e-lotaessai-[a-f0-9]{32}$/.test(m.tag) || m.projectId !== "acadea-staging") throw new Error("Manifeste ambigu : arrêt.");
      const schools = [...m.schools, ...(m.loadSchools ?? [])];
      report.effacement = await purgeStagingFixture({ db: s.db, auth: s.auth, bucket: s.bucket, projectId, tag: m.tag, extraUids: m.users.map((u) => u.uid), knownSchoolIds: schools });
      await new Promise((resolve) => setTimeout(resolve, 90_000)); // les fonctions réécrivent des résumés pendant l'effacement
      let removed = 0;
      for (const collection of Object.values(SUMMARY_PATHS)) {
        for (const school of schools) {
          for (const doc of (await s.db.collection(collection).where("schoolId", "==", school).get()).docs) if (school.startsWith(`${m.tag}-`)) { await doc.ref.delete(); removed += 1; }
        }
      }
      const leftovers = await fixtureLeftovers(s.db, m.tag, schools);
      ok("Effacement complet des données fictives (résumés compris)", leftovers.length === 0, leftovers.join(", "));
      writeFileSync(manifestPath, JSON.stringify({ ...m, retired: true, summariesRemoved: removed, closedAt: new Date().toISOString() }, null, 2));
    }
  }
} finally {
  writeFileSync(`${out}/${phase}-${Date.now()}.json`, JSON.stringify(report, null, 2));
  await s.close();
}
