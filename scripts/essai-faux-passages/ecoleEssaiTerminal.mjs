// « École d'essai Terminal » sur le SITE D'ESSAI (acadea-staging) seulement.
//   node scripts/essai-faux-passages/ecoleEssaiTerminal.mjs lire     LECTURE SEULE : passages reçus, résultats, doublons, heures
//   node scripts/essai-faux-passages/ecoleEssaiTerminal.mjs creer    2 personnes d'essai par le chemin normal du serveur
// Ne lit jamais la clé du terminal (biometricTerminalKeys) et n'écrit jamais sur le terminal. N'affiche aucun nom de personne.
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { guard, services, projectId } from '../socialFinanceStagingFixture.mjs';
import { saveManualStudent } from '../../api/_lib/manualStudentSave.js';
import { createServicePersonnel } from '../../api/provision-school-account.js';
import { matriculeToTerminalNumber } from '../../api/_lib/biometricSync.js';

const phase = process.argv[2];
if (!['lire', 'creer'].includes(phase)) throw Error('Usage : lire | creer');
guard();
if (projectId !== 'acadea-staging' || process.env.GOOGLE_CLOUD_PROJECT !== 'acadea-staging') throw Error('Refusé : projet autre que acadea-staging.');
const state = 'diagnostics/essai-faux-passages';
mkdirSync(state, { recursive: true });
const s = services();
const plain = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

try {
  const schools = (await s.db.collection('schools').select('name', 'status', 'activeSchoolYearId', 'timeZone', 'educationLevels').get()).docs.filter((d) => plain(d.data().name) === 'ecole d essai terminal');
  if (schools.length !== 1) throw Error(`École d'essai Terminal : ${schools.length} trouvée(s), arrêt.`);
  const schoolDoc = schools[0];
  const school = { id: schoolDoc.id, ...schoolDoc.data() };
  console.log('École :', JSON.stringify({ id: school.id, status: school.status, activeSchoolYearId: school.activeSchoolYearId, timeZone: school.timeZone ?? '(défaut Kinshasa)' }));
  if (phase === 'lire') await lire(school);
  else await creer(school);
} finally {
  await s.close();
}

async function lire(school) {
  const terminals = (await s.db.collection('biometricTerminals').where('schoolId', '==', school.id).get()).docs.map((d) => d.data());
  console.log('Terminaux :', JSON.stringify(terminals.map((t) => ({ nom: t.name, numeroDeSerie: t.serialNumber, statut: t.status, dernierEnvoi: t.lastSyncAt, fuseauDifferent: t.timeZoneMismatch, horlogeAVerifier: t.clockNeedsCheck, ecartHorloge: t.lastClockOffsetSeconds }))));
  const docs = (await s.db.collection('biometricPassages').where('schoolId', '==', school.id).get()).docs;
  const passages = docs.map((d) => ({ docId: d.id, ...d.data() }));
  const byOutcome = {};
  for (const p of passages) byOutcome[p.outcome] = (byOutcome[p.outcome] ?? 0) + 1;
  const ids = new Set(passages.map((p) => p.docId));
  const pairs = new Set(passages.map((p) => `${p.terminalId}|${p.personNumber}|${String(p.terminalTime).slice(0, 19)}`));
  const idem = new Set(passages.map((p) => p.idempotencyKey));
  const flags = {};
  for (const p of passages) for (const f of p.flags ?? []) flags[f] = (flags[f] ?? 0) + 1;
  // Heure : l'heure affichée par le terminal (avant l'étiquette) doit être l'heure locale lue, et l'instant = cette heure à +01:00.
  let heureOk = 0; const heureKo = [];
  for (const p of passages) {
    const wall = String(p.terminalTime).slice(0, 19);
    const expectedInstant = new Date(`${wall}+01:00`).toISOString();
    const good = p.localTime === wall.slice(11, 16) && p.localDate === wall.slice(0, 10) && p.occurredAt === expectedInstant && (p.flags ?? []).includes('timezone_mismatch') === !String(p.terminalTime).endsWith('+01:00');
    if (good) heureOk += 1; else if (heureKo.length < 5) heureKo.push({ terminalTime: p.terminalTime, localDate: p.localDate, localTime: p.localTime, occurredAt: p.occurredAt, flags: p.flags });
  }
  const labels = {};
  for (const p of passages) { const l = String(p.terminalTime).slice(19) || '(aucune)'; labels[l] = (labels[l] ?? 0) + 1; }
  const days = {};
  for (const p of passages) days[p.localDate] = (days[p.localDate] ?? 0) + 1;
  const numbers = {};
  for (const p of passages) numbers[p.personNumber] = (numbers[p.personNumber] ?? 0) + 1;
  const received = {};
  for (const p of passages) { const k = String(p.receivedAt).slice(0, 19); received[k] = (received[k] ?? 0) + 1; }
  const sorted = [...passages].sort((a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt)));
  const examples = [sorted[0], sorted[Math.floor(sorted.length / 2)], sorted[sorted.length - 1]].filter(Boolean)
    .map((p) => ({ numero: p.personNumber, terminalTime: p.terminalTime, heureLocaleLue: `${p.localDate} ${p.localTime}`, instantUtc: p.occurredAt, ecart: p.clockDriftSeconds, marques: p.flags }));
  const out = {
    total: passages.length, parResultat: byOutcome, identifiantsUniques: ids.size, numeroEtHeureUniques: pairs.size, idempotencyKeysUniques: idem.size,
    marques: flags, etiquettesDeFuseau: labels, heuresConformes: heureOk, heuresNonConformes: heureKo, parJourLocal: days,
    numerosDifferents: Object.keys(numbers).length, numeros: numbers, envoisRecus: received, exemples: examples,
    personnesLiees: passages.filter((p) => p.personId).length, presencesEcrites: passages.filter((p) => p.attendanceWritten).length,
    ecartsHorloge: [...new Set(passages.map((p) => p.clockDriftSeconds))].slice(0, 10),
  };
  writeFileSync(`${state}/ecole-essai-terminal-lecture.json`, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 1));
  const classes = (await s.db.collection('classes').where('schoolId', '==', school.id).get()).docs.map((d) => ({ id: d.id, ...d.data() }))
    .filter((c) => c.schoolYearId === school.activeSchoolYearId);
  console.log('Classes de l\'année active :', JSON.stringify(classes.map((c) => ({ id: c.id, name: c.name, section: c.section, parent: c.parentClassId ?? null, option: c.classOptionKey ?? null, active: c.active }))));
  const year = school.activeSchoolYearId ? (await s.db.doc(`schoolYears/${school.activeSchoolYearId}`).get()).data() : null;
  console.log('Année active :', JSON.stringify(year ? { name: year.name, status: year.status, schoolId: year.schoolId === school.id } : null));
}

async function creer(school) {
  const yearId = school.activeSchoolYearId;
  const year = yearId ? (await s.db.doc(`schoolYears/${yearId}`).get()).data() : null;
  if (!year || year.status !== 'active' || year.schoolId !== school.id) throw Error('Pas d\'année active : rien n\'est créé.');
  const all = (await s.db.collection('classes').where('schoolId', '==', school.id).get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => c.schoolYearId === yearId && c.active !== false);
  const classes = all.filter((c) => !c.parentClassId && !c.classOptionKey && !all.some((child) => child.parentClassId === c.id) && !/humanit/i.test(plain(c.name)));
  // Comme l'écran d'inscription : les classes sont les noms officiels (CLASSES) des niveaux de l'école ; une fiche
  // « classes » n'existe que pour une sous-classe ou une option. Sans fiche : « 1ère Primaire », sans classId.
  const levels = Array.isArray(school.educationLevels) ? school.educationLevels : [];
  const official = classes.find((c) => c.name === '1ère Primaire') ?? classes[0] ?? (levels.includes('Primaire') ? { id: null, name: '1ère Primaire', section: 'Primaire' } : null);
  if (!official) throw Error('Pas de classe possible dans l\'école : rien n\'est créé.');
  const klass = official;
  const existing = (await s.db.collection('students').where('schoolId', '==', school.id).get()).docs.filter((d) => plain(`${d.data().nom} ${d.data().postnom} ${d.data().prenom}`) === plain('Essai Empreinte Élève'));
  if (existing.length) throw Error('Un élève d\'essai existe déjà : rien n\'est créé.');

  // Acteur temporaire SANS compte de connexion (fiche « users » seulement), effacé juste après : les deux actions serveur
  // exigent un Administrateur actif de l'école ; ainsi rien n'est attribué au compte de Pacifique.
  const actorId = `essai-empreinte-acteur-${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const actorRef = s.db.doc(`users/${actorId}`);
  const settingsSnapshot = await s.db.doc(`attendanceSettings/attendance-settings__${school.id}__${yearId}`).get();
  const settings = settingsSnapshot.exists ? settingsSnapshot.data() : null;
  console.log('Heure limite d\'arrivée :', JSON.stringify(settings ? { defaultLateAfter: settings.defaultLateAfter ?? null, defaultSchedule: settings.defaultSchedule ?? null, sectionSchedule: settings.sectionSchedule ?? null, sectionLateAfter: settings.sectionLateAfter ?? null, schoolDays: settings.schoolDays ?? null } : 'aucun réglage de présence'));
  const created = { ecole: school.id, annee: yearId, classe: { id: klass.id, name: klass.name }, acteurTemporaire: `users/${actorId}`, documents: [], compteursModifies: [] };
  await actorRef.create({ id: actorId, role: 'school_admin', schoolId: school.id, name: 'Essai empreinte (script)', email: `${actorId}@example.invalid`, active: true, status: 'active', fixtureNote: 'acteur temporaire, effacé à la fin' });
  const caller = { uid: actorId, role: 'school_admin', schoolId: school.id, name: 'Essai empreinte (script)' };
  try {
    const studentId = `student-${randomUUID()}`;
    const savedStudent = await saveManualStudent({ db: s.db, caller, body: { intent: 'create', student: {
      id: studentId, schoolId: school.id, schoolYearId: yearId, status: 'ACTIVE', nom: 'Essai', postnom: 'Empreinte', prenom: 'Élève', sexe: 'F',
      className: klass.name, ...(klass.id ? { classId: klass.id } : {}), ...(klass.section ? { section: klass.section } : {}),
    } } });
    const student = savedStudent.student;
    console.log('Élève créé :', JSON.stringify({ id: student.id, matricule: student.matricule, classe: student.className, section: student.section, statut: student.status }));
    const phone = `+243 990 ${String(Math.floor(Math.random() * 900000) + 100000)}`;
    const { personnel } = await createServicePersonnel({ db: s.db, caller, body: { action: 'create-service-personnel', schoolId: school.id, name: 'Essai Empreinte Personnel', phone, jobTitle: 'Agent de sécurité' } });
    console.log('Personnel créé :', JSON.stringify({ id: personnel.id, matricule: personnel.matricule, fonction: personnel.jobTitle, statut: personnel.status }));
    // Tout ce que les deux actions ont écrit, retrouvé par l'acteur temporaire ou l'identifiant.
    const audits = (await s.db.collection('auditLogs').where('schoolId', '==', school.id).where('actorId', '==', actorId).get()).docs.map((d) => `auditLogs/${d.id}`);
    const changeLogs = (await s.db.collection('studentChangeLogs').where('studentId', '==', student.id).get().catch(() => ({ docs: [] }))).docs.map((d) => `studentChangeLogs/${d.id}`);
    const locks = (await s.db.collection('studentIdentityLocks').where('studentId', '==', student.id).get()).docs.map((d) => `studentIdentityLocks/${d.id}`);
    const phoneLocks = (await s.db.collection('servicePersonnelPhoneLocks').where('personnelId', '==', personnel.id).get()).docs.map((d) => `servicePersonnelPhoneLocks/${d.id}`);
    created.documents = [`students/${student.id}`, `personnelProfiles/${personnel.id}`, ...audits, ...changeLogs, ...locks, ...phoneLocks];
    created.compteursModifies = [`studentMatriculeCounters/${school.id}__${yearId}`, `studentMatriculeCounters/${school.id}__prefix__${student.matricule.slice(0, 6)}`, `schools/${school.id}/counters/personnelMatricules`];
    created.eleve = { id: student.id, matricule: student.matricule, numeroTerminal: matriculeToTerminalNumber(student.matricule) };
    created.personnel = { id: personnel.id, matricule: personnel.matricule, numeroTerminal: matriculeToTerminalNumber(personnel.matricule), telephoneFictif: phone };
  } finally {
    await actorRef.delete();
    created.acteurTemporaireEfface = !(await actorRef.get()).exists;
    created.creeLe = new Date().toISOString();
    writeFileSync(`${state}/personnes-essai-empreinte.json`, JSON.stringify(created, null, 2));
    console.log('Créé :', JSON.stringify(created, null, 1));
  }
}
