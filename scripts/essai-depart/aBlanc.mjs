// Essai À BLANC de l'outil : base en mémoire, vrai code du serveur, AUCUN réseau, aucun compte. À lancer librement :
//   node scripts/essai-depart/aBlanc.mjs
import assert from 'node:assert/strict';
import { hashTerminalKey, receiveTerminalPassages } from '../../api/_lib/biometricSync.js';
import { cancelManualDeparture, readDepartureReasons, readDepartures, recordManualDeparture } from '../../api/_lib/manualDeparture.js';
import { saveSchoolPause } from '../../api/_lib/schoolLeave.js';
import { ACCOUNTS, badTime, essai, fixture, ids } from './gestes.mjs';

globalThis.fetch = () => { throw Error('Réseau interdit pendant l\'essai à blanc.'); };
console.error = (...words) => { throw Error(`Erreur du serveur pendant l'essai à blanc : ${words.join(' ')}`); };
const TAG = `e2e-depart-${'a'.repeat(32)}`, KEY = 'cle-a-blanc';

function memory(seed, sabotage) {
  const rows = new Map(seed.map((row) => [row.path, structuredClone(row.data)])); let auto = 0;
  const put = (path, data, merge) => { if (Object.values(data).some((value) => value === undefined)) throw Error(`Champ vide refusé par la base : ${path}`); if (!(sabotage?.(path))) rows.set(path, structuredClone(merge ? { ...rows.get(path), ...data } : data)); };
  const update = (path, data) => { const next = structuredClone(rows.get(path)); for (const [key, value] of Object.entries(data)) { const parts = key.split('.'), last = parts.pop(); parts.reduce((level, part) => level[part] ??= {}, next)[last] = value; } rows.set(path, next); };
  const doc = (path) => ({ path, id: path.split('/').at(-1), get: async () => snap(path), set: async (data, options) => put(path, data, options?.merge), create: async (data) => { assert(!rows.has(path)); put(path, data); }, update: async (data) => update(path, data), delete: async () => { rows.delete(path); } });
  const snap = (path) => ({ exists: rows.has(path), id: path.split('/').at(-1), ref: doc(path), data: () => structuredClone(rows.get(path)) });
  const query = (name, filters = []) => ({
    where: (field, sign, value) => { assert.equal(sign, '=='); return query(name, [...filters, [field, value]]); }, limit: () => query(name, filters), select: () => query(name, filters),
    get: async () => { const docs = [...rows.keys()].filter((path) => path.startsWith(`${name}/`) && path.split('/').length === name.split('/').length + 1 && filters.every(([field, value]) => rows.get(path)[field] === value)).map(snap); return { docs, size: docs.length, empty: !docs.length }; },
    doc: () => doc(`${name}/auto-${auto += 1}`) });
  return { rows, db: { doc, collection: (name) => query(name), batch: () => { const list = []; return { set: (ref, data) => list.push([ref.path, data]), commit: async () => list.forEach(([path, data]) => put(path, data)) }; },
    runTransaction: async (work) => work({ get: (target) => target.get(), set: (ref, data, options) => put(ref.path, data, options?.merge), create: (ref, data) => { assert(!rows.has(ref.path)); put(ref.path, data); }, delete: (ref) => { rows.delete(ref.path); }, update: (ref, data) => update(ref.path, data) }) } };
}

function world(startIso, sabotage) {
  let now = Date.parse(startIso);
  const { users, documents, later } = fixture(TAG, 'abcd', now), id = ids(TAG), { rows, db } = memory(documents, sabotage), lines = [];
  const serial = documents.find((row) => row.path.startsWith('biometricTerminals/')).data.serialNumber;
  rows.set(`biometricTerminalKeys/${id.terminal}`, { schoolId: id.school, terminalId: id.terminal, keyHash: hashTerminalKey(KEY), status: 'active' });
  const actions = { 'early-departures': readDepartures, 'departure-reasons': readDepartureReasons, 'record-manual-departure': recordManualDeparture, 'cancel-manual-departure': cancelManualDeparture, 'save-school-pause': saveSchoolPause };
  const env = { db, now: () => now, pause: async () => undefined, log: (line) => lines.push(line),
    send: (passages) => receiveTerminalPassages({ db, key: KEY, nowMs: now, rateLimit: async () => undefined, body: { terminalSerial: serial, passages: passages.map((passage) => ({ ...passage, terminalSerial: serial })) } }),
    call: async (role, action, body) => { const user = users.find((item) => item.key === role); assert(ACCOUNTS[role]);
      try { return { status: 200, body: await actions[action]({ db, caller: { uid: user.uid, name: user.key, ...user.claims }, body, nowMs: now }) }; } catch (error) { if (!error.statusCode) throw error; return { status: error.statusCode, body: { error: error.message } }; } } };
  return { tool: essai(env, TAG), rows, lines, env, id, later, wait: (minutes) => { now += minutes * 60_000; }, planned: new Set([...documents.map((row) => row.path), ...later]) };
}

// 1. Vérification sans téléphone : tout OUI, à toutes les heures permises, un samedi compris.
for (const start of ['2026-12-31T07:46:20', '2026-12-31T10:00:05', '2026-12-31T12:29:59', '2026-12-31T12:45:00', '2026-12-31T17:10:00', '2026-12-31T21:29:30', '2027-01-02T10:00:00']) {
  const { tool, lines } = world(`${start}+01:00`), no = await tool.verifier();
  if (start.includes('T10:00:05') || no) console.log(lines.join('\n'));
  assert.equal(no, 0, start); assert.equal(lines.filter((line) => line.startsWith('OUI')).length, 10, start);
  console.log(`À blanc, ${start} : 10 réponses OUI.`);
}
// 2. Gestes du téléphone, dans l'ordre, avec la saisie de Pacifique entre « directeur » et « motif ».
for (const typed of ['annulée', 'oubliée', 'aucune']) {
  const { tool, lines, wait, env, id, rows, planned } = world('2026-12-31T10:20:00+01:00');
  assert.equal(await tool.verifier(), 0); lines.length = 0; wait(5);
  const day = await tool.parent(); wait(4); await tool.directeur(day); wait(3);
  const body = { schoolId: id.school, date: '2026-12-31', personId: id.pupil.grace, personIds: [id.pupil.grace], time: '10:28', reason: 'Renvoyé pour frais' };
  if (typed !== 'aucune') assert.equal((await env.call('discipline', 'record-manual-departure', body)).status, 200);
  if (typed === 'annulée') assert.equal((await env.call('discipline', 'cancel-manual-departure', body)).status, 200);
  wait(4); await tool.motif(day); wait(4); await tool.administrateur(day); wait(1); await tool.administrateur(day); await tool.etat();
  if (typed === 'annulée') console.log(lines.join('\n'));
  assert.equal(lines.filter((line) => line.startsWith('OUI —')).length, 5); assert(!lines.some((line) => line.startsWith('NON')));
  // Tout document créé appartient à l'école fictive ou figure au manifeste : « effacer » le trouve.
  for (const [path, data] of rows) assert(planned.has(path) || data.schoolId === id.school, `Document hors nettoyage : ${path}`);
  wait(120); await assert.rejects(tool.motif(day), /relancez « parent »/);
}
// 3. L'outil sait dire NON : messages perdus, puis présence perdue.
for (const [name, sabotage] of [['messages perdus', (path) => path.startsWith('notifications/')], ['départs à la main perdus', (path) => path.startsWith('staffAttendance/')]]) {
  const { tool, lines } = world('2026-12-31T10:00:00+01:00', sabotage), no = await tool.verifier();
  assert(no > 0 && lines.at(-1).includes('NON')); console.log(`À blanc, ${name} : ${no} réponse(s) NON, comme attendu.`);
}
assert.match(badTime(Date.parse('2027-01-03T10:00:00+01:00')), /Dimanche/); assert.match(badTime(Date.parse('2026-12-31T07:45:00+01:00')), /7 h 46/); assert.equal(badTime(Date.parse('2026-12-31T21:29:59+01:00')), null);
console.log('Essai à blanc terminé : tout est bon.');
