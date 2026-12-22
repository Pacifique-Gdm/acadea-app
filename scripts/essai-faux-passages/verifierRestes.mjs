// Vérification À PART, lecture seule : restes du dernier essai des faux passages sur acadea-staging.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { guard, services, projectId } from '../socialFinanceStagingFixture.mjs';
import { fixtureLeftovers } from '../stagingFixturePurge.mjs';
guard();
if (projectId !== 'acadea-staging') throw Error('Refusé.');
const m = JSON.parse(readFileSync('diagnostics/essai-faux-passages/manifeste.json', 'utf8'));
const s = services();
try {
  const leftovers = await fixtureLeftovers(s.db, m.tag, [m.school]);
  const paths = [...m.documents, ...m.rateLimitPaths, `biometricTerminalKeys/${m.terminal}`, `schools/${m.school}`];
  const remaining = [];
  for (const p of paths) if ((await s.db.doc(p).get()).exists) remaining.push(p);
  const serial = (await s.db.collection('biometricTerminals').where('serialNumber', '==', m.serial).get()).size;
  const passages = (await s.db.collection('biometricPassages').where('serialNumber', '==', m.serial).get()).size;
  let account = 0;
  for (const u of m.users) { try { await s.auth.getUser(u.uid); account++; } catch (e) { if (e.code !== 'auth/user-not-found') throw e; } }
  console.log(JSON.stringify({ restesParCollection: leftovers, documentsConnusRestants: remaining.length, cheminsVerifies: paths.length, terminauxMemeNumero: serial, passagesMemeNumero: passages, comptesRestants: account }));
} finally { await s.close(); }
