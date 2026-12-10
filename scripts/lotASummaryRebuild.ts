// Lot A — remplissage (bloc 2) et contrôle quotidien (bloc 3) des résumés d'école. LANCÉ PAR LA SESSION MÈRE.
//   TOKEN=$(gcloud auth print-access-token) npx tsx scripts/lotASummaryRebuild.ts <projet> <étape> [--ecole=ID] [--confirmer]
// projet : acadea-staging ou acadea-production (toujours le site d'essai d'abord).
// étapes :
//   mesurer          lecture seule : écoles actives, élèves, paiements, lectures prévues ;
//   remplir          reconstruit chaque école À PARTIR DE SES VRAIES FICHES (même calcul que la fonction serveur), puis compare
//                    au centime avec le calcul actuel du Dashboard (toutes sections et chaque section) ; école juste ⇒ marquée
//                    « complete » (les écrans pourront s'en servir) ; ARRÊT AU PREMIER ÉCART. Sans --confirmer : essai à blanc.
//   verifier         contrôle quotidien, lecture seule : chaque école marquée « complete » recomparée au centime ; écart ⇒ code 1.
//   retour-arriere   avec --confirmer : retire la marque « complete » (et l'interrupteur) de tous les résumés ⇒ tous les écrans reviennent au calcul actuel.
//   basculer         BLOC 4, seulement après 3 jours sans écart : recompare au centime CHAQUE école marquée « complete » ;
//                    si TOUTES sont justes, pose l'interrupteur `screens: true` (les Dashboards de la Coordination et de la
//                    Sous-coordination lisent alors les résumés) ; au moindre écart ou résumé incomplet : RIEN n'est posé.
//                    Sans --confirmer : essai à blanc.
//   basculer-retour  avec --confirmer : retire l'interrupteur de tous les résumés ⇒ les écrans reviennent au calcul actuel
//                    (les résumés restent remplis et contrôlés chaque jour).
// Conditions de Pacifique (4/12) : AUCUNE donnée existante modifiée. Ce script n'écrit QUE dans summaryStudentLines,
// summaryOperationLines, schoolSummaries et schoolDaySummaries ; il ne fait que LIRE élèves, paiements, frais, dépenses, entrées.
import { mkdirSync, writeFileSync } from "node:fs";
import { FieldValue, Firestore, type DocumentReference } from "@google-cloud/firestore";
import { GoogleAuth, OAuth2Client } from "google-auth-library";
import { SUMMARY_CALC_VERSION, SUMMARY_PATHS } from "../functions/src/summaries/summaryMath";
import { summaryCore } from "./lotASummaryCore";

const [projectId, step, ...flags] = process.argv.slice(2);
const confirmed = flags.includes("--confirmer");
const onlySchool = flags.find((flag) => flag.startsWith("--ecole="))?.slice("--ecole=".length);
if (!["acadea-staging", "acadea-production"].includes(projectId ?? "")) throw new Error("Projet : acadea-staging ou acadea-production.");
if (!["mesurer", "remplir", "verifier", "retour-arriere", "basculer", "basculer-retour"].includes(step ?? "")) throw new Error("Étape : mesurer, remplir, verifier, retour-arriere, basculer ou basculer-retour.");
if (!process.env.TOKEN) throw new Error("Lancez d'abord : TOKEN=$(gcloud auth print-access-token)");
const out = "diagnostics/lot-a-remplissage";
mkdirSync(out, { recursive: true });

const authClient = new OAuth2Client({ quotaProjectId: projectId });
authClient.setCredentials({ access_token: process.env.TOKEN });
const db = new Firestore({ projectId, preferRest: true, auth: new GoogleAuth({ projectId, authClient }) });
const { schools, source, rebuildSchool, compare, wait } = summaryCore(db, { onlySchool });
const report: Record<string, unknown>[] = [];
const save = () => writeFileSync(`${out}/${step}-${projectId}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(report, null, 2));
let exitCode = 0;
try {
  const targets = await schools();
  console.log(`${targets.length} école(s) avec une année active lisible.`);
  if (step === "mesurer") {
    for (const { school, year } of targets) {
      const count = async (collection: string, field = "schoolYearId") => (await db.collection(collection).where("schoolId", "==", school.id).where(field, "==", year.id).count().get()).data().count;
      const row = { ecole: school.id, nom: school.name, annee: year.name, eleves: await count("students"), paiements: await count("payments"), depenses: await count("expenses") };
      report.push({ ...row, lecturesPrevues: row.eleves * 12 + row.paiements + row.depenses * 2 });
    }
    console.table(report);
  } else if (step === "retour-arriere") {
    const docs = (await db.collection(SUMMARY_PATHS.school).where("complete", "==", true).get()).docs;
    console.log(`${docs.length} résumé(s) marqué(s) « complete ».`);
    if (confirmed) for (const doc of docs) await doc.ref.update({ complete: false, screens: false, rollbackAt: new Date().toISOString() });
    console.log(confirmed ? "Marque retirée : tous les écrans reviennent au calcul actuel." : "Essai à blanc : ajoutez --confirmer.");
  } else if (step === "basculer-retour") {
    const docs = (await db.collection(SUMMARY_PATHS.school).where("screens", "==", true).get()).docs;
    console.log(`${docs.length} résumé(s) avec l'interrupteur posé.`);
    if (confirmed) for (const doc of docs) await doc.ref.update({ screens: false, screensOffAt: new Date().toISOString() });
    console.log(confirmed ? "Interrupteur retiré : tous les écrans reviennent au calcul actuel." : "Essai à blanc : ajoutez --confirmer.");
  } else if (step === "basculer") {
    // Tout ou rien : une seule école incomplète ou en écart et l'interrupteur n'est posé nulle part.
    const ready: { ref: DocumentReference; fields: Record<string, unknown> }[] = [];
    for (const { school, year } of targets) {
      const summaryRef = db.doc(`${SUMMARY_PATHS.school}/${school.id}__${year.id}`);
      const current = await summaryRef.get();
      if (current.get("complete") !== true || current.get("calcVersion") !== SUMMARY_CALC_VERSION) {
        report.push({ ecole: school.id, nom: school.name, resultat: "incomplet" });
        console.log(`RÉSUMÉ INCOMPLET — ${school.name} : lancez d'abord « remplir ».`);
        exitCode = 1;
        continue;
      }
      let data = await source(school, year);
      let result = await compare(school, year, data);
      if (result.status === "ecart") { await wait(20_000); data = await source(school, year); result = await compare(school, year, data); }
      report.push({ ecole: school.id, nom: school.name, annee: year.name, resultat: result.status, details: result.details });
      console.log(`${result.status === "juste" ? "JUSTE AU CENTIME" : result.status === "ecart" ? "ÉCART" : "RESTE AU CALCUL ACTUEL"} — ${school.name}`);
      if (result.status !== "juste") { exitCode = 1; continue; }
      // L'écran exige l'école, l'année et des compteurs dans la fiche (école sans aucune opération : compteurs vides).
      ready.push({ ref: summaryRef, fields: { schoolId: school.id, schoolYearId: year.id, ...(current.get("c") === undefined ? { c: {} } : {}), screens: true, screensOnAt: new Date().toISOString() } });
    }
    if (exitCode) console.error("BASCULE REFUSÉE : au moins une école n'est pas juste au centime. Aucun interrupteur posé.");
    else if (!confirmed) console.log(`Essai à blanc : ${ready.length} école(s) prête(s). Ajoutez --confirmer pour poser l'interrupteur.`);
    else {
      for (const { ref, fields } of ready) await ref.update(fields);
      console.log(`Interrupteur posé pour ${ready.length} école(s). Retour arrière : étape « basculer-retour --confirmer ».`);
    }
  } else {
    for (const { school, year } of targets) {
      const summaryRef = db.doc(`${SUMMARY_PATHS.school}/${school.id}__${year.id}`);
      if (step === "verifier" && (await summaryRef.get()).get("complete") !== true) continue;
      let data = await source(school, year);
      if (step === "remplir") {
        if (!confirmed) { report.push({ ecole: school.id, nom: school.name, aRemplir: data.students.length + data.payments.length + data.expenses.length + data.cashInflows.length }); continue; }
        const lines = await rebuildSchool(school, year, data);
        console.log(`École ${school.name} : ${lines} ligne(s) refaite(s) à partir des vraies fiches.`);
      }
      let result = await compare(school, year, data);
      if (result.status === "ecart") {
        // Un paiement arrivé pendant la comparaison : on relit une fois après 20 s avant de conclure.
        await wait(20_000);
        data = await source(school, year);
        result = await compare(school, year, data);
      }
      report.push({ ecole: school.id, nom: school.name, annee: year.name, resultat: result.status, details: result.details });
      console.log(`${result.status === "juste" ? "JUSTE AU CENTIME" : result.status === "ecart" ? "ÉCART" : "RESTE AU CALCUL ACTUEL"} — ${school.name}`);
      if (result.status === "ecart") {
        exitCode = 1;
        if (step === "remplir") { console.error("ARRÊT AU PREMIER ÉCART (condition de Pacifique) : détails dans le rapport."); break; }
        continue;
      }
      if (step === "remplir") {
        await summaryRef.set(result.status === "juste"
          ? { complete: true, calcVersion: SUMMARY_CALC_VERSION, rebuiltAt: new Date().toISOString(), checkedAt: new Date().toISOString(), aVerifier: FieldValue.delete() }
          : { complete: false, rebuiltAt: new Date().toISOString() }, { merge: true });
      }
    }
    if (step === "remplir" && !confirmed) { console.table(report); console.log("Essai à blanc : rien n'a été écrit. Ajoutez --confirmer."); }
  }
} finally {
  save();
  await db.terminate();
}
process.exit(exitCode);
