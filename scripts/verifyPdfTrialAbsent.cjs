// Garde de la construction de PRODUCTION : le réglage d'essai des PDF d'argent (src/utils/pdfVectorTrial.ts)
// doit avoir disparu du programme. Si le nom de la marque d'essai s'y trouve, la construction est refusée.
const { readdirSync, readFileSync, statSync } = require("node:fs");
const { join } = require("node:path");

const TRIAL_MARK = "acadeaPdfVraiTexteEssai";

function findTrialMark(directory) {
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(js|mjs|html)$/.test(name) && readFileSync(path, "utf8").includes(TRIAL_MARK)) found.push(path);
    }
  };
  walk(directory);
  return found;
}

if (require.main === module) {
  const directory = process.argv[2] || "dist";
  const found = findTrialMark(directory);
  if (found.length) {
    console.error(`Construction de production refusée : le réglage d'essai des PDF est présent dans ${found.join(", ")}.`);
    process.exit(1);
  }
  console.log("Réglage d'essai des PDF absent de la construction : OK.");
}

module.exports = { TRIAL_MARK, findTrialMark };
