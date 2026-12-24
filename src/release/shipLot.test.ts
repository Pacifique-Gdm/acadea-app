// 24/12/2026 (Pacifique) : les contrôles lourds ne tournent plus sur une PR en brouillon. GitHub compte un contrôle
// sauté comme réussi : ship-lot.sh doit donc le refuser. Essai du VRAI script avec un faux `gh` (aucun réseau, aucune
// vraie PR) ; `vercel`, `curl` et `sleep` sont faux aussi.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const GIT_BASH = "C:/Program Files/Git/bin/bash.exe";
const BASH = process.platform === "win32" && existsSync(GIT_BASH) ? GIT_BASH : "bash";
const HEAVY = ["application-and-functions", "authenticated-emulator-e2e", "offline-emulator-e2e", "firebase-rules", "version-check"];
const GREEN: Record<string, string> = { ...Object.fromEntries(HEAVY.map((name) => [name, "pass"])), "offline-staging-e2e": "skipping" };

let root = "";
let sha = "";

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "acadea-ship-lot-"));
  const deploy = join(root, "deploy");
  const fake = join(root, "faux");
  mkdirSync(deploy); mkdirSync(fake);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: deploy, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  git("init", "-b", "main");
  writeFileSync(join(deploy, "package.json"), '{"version":"1.0.0"}');
  git("add", "package.json");
  git("-c", "user.name=Essai", "-c", "user.email=essai@example.test", "-c", "commit.gpgsign=false", "commit", "-m", "essai");
  git("remote", "add", "origin", ".");
  sha = git("rev-parse", "HEAD");
  writeFileSync(join(fake, "gh"), `#!/usr/bin/env bash
echo "$*" >> appels.txt
case "$*" in
  *"--json state,mergeCommit"*) echo "$FAUX_ETAT";;
  *"--json isDraft"*) echo "$FAUX_BROUILLON";;
  "pr checks"*"--watch"*) ;;
  "pr checks"*) cat controles.txt;;
  *"--json headRefName"*) echo "branche-absente";;
  *) exit 1;;
esac
`, { mode: 0o755 });
  for (const name of ["vercel", "curl", "sleep"]) writeFileSync(join(fake, name), "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

function ship(checks: Record<string, string>, { draft = "false", state = "OPEN " } = {}) {
  const cwd = join(root, "faux");
  writeFileSync(join(cwd, "appels.txt"), "");
  writeFileSync(join(cwd, "controles.txt"), Object.entries(checks).map(([name, result]) => `${name}\t${result}\t1m\thttps://example.test\n`).join(""));
  const run = spawnSync(BASH, ["-c", 'PATH="$PWD:$PATH" exec bash "$SCRIPT" 123'], { cwd, encoding: "utf8", env: {
    ...process.env, SCRIPT: resolve("scripts/release/ship-lot.sh").replaceAll("\\", "/"), ACADEA_DEPLOY_DIR: join(root, "deploy").replaceAll("\\", "/"),
    ACADEA_JOURNAL: "", ACADEA_PASSATION: join(root, "absent.md"), ACADEA_PASSATION_SAUVEGARDE: join(root, "absent-2.md"), FAUX_ETAT: state, FAUX_BROUILLON: draft } });
  const calls = readFileSync(join(cwd, "appels.txt"), "utf8");
  // Quoi qu'il arrive ici, aucune fusion.
  expect(calls).not.toContain("pr merge");
  expect(run.status).toBe(1);
  return { out: run.stdout, calls };
}
/** Les contrôles sont acceptés : le script va plus loin et s'arrête sur la branche, absente de l'essai. */
const ACCEPTED = "ARRÊT : récupération des branches";

describe("ship-lot.sh : jamais une PR dont les contrôles ont été sautés", { timeout: 60_000 }, () => {
  it("tous verts, offline-staging-e2e sauté : contrôles acceptés", () => {
    expect(ship(GREEN).out).toContain(ACCEPTED);
  });
  it("PR en brouillon, ou état du brouillon inconnu : refusée avant tout, même toute verte", () => {
    for (const draft of ["true", ""]) {
      const { out, calls } = ship(GREEN, { draft });
      expect(out).toContain("ARRÊT : PR en brouillon");
      expect(calls).not.toContain("pr checks");
    }
  });
  it.each(HEAVY)("%s sauté ou absent : refusée", (name) => {
    expect(ship({ ...GREEN, [name]: "skipping" }).out).toContain(`ARRÊT : contrôle ${name} absent, sauté ou non vert`);
    const without = { ...GREEN }; delete without[name];
    expect(ship(without).out).toContain(`ARRÊT : contrôle ${name} absent, sauté ou non vert`);
  });
  it("les autres contrôles restent exigés : rouge, en attente ou sauté = refusée", () => {
    for (const result of ["fail", "pending", "cancel", "skipping"]) expect(ship({ ...GREEN, "captures-locales": result }).out).toContain("ARRÊT : contrôle non vert ou sauté");
    expect(ship({ ...GREEN, "offline-staging-e2e": "fail" }).out).toContain("ARRÊT : contrôle non vert ou sauté");
    expect(ship({ ...GREEN, "captures-locales": "pass" }).out).toContain(ACCEPTED);
  });
  it("reprise d'une PR déjà fusionnée : même règle", () => {
    const state = `MERGED ${sha}`;
    expect(ship({ ...GREEN, "firebase-rules": "skipping" }, { state }).out).toContain("ARRÊT : contrôle firebase-rules absent, sauté ou non vert");
    expect(ship(GREEN, { state }).out).toContain("ARRÊT : version en ligne avant introuvable");
  });
});

describe("contrôles GitHub : rien de lourd sur une PR en brouillon", () => {
  const CONDITION = "if: github.event_name != 'pull_request' || github.event.pull_request.draft == false";
  it.each([["preproduction-ci", 3], ["authenticated-emulator-ci", 1], ["captures-locales", 1]] as const)("%s : sauté en brouillon, lancé à la sortie du brouillon", (file, jobs) => {
    const text = readFileSync(`.github/workflows/${file}.yml`, "utf8");
    expect(text).toContain("types: [opened, synchronize, reopened, ready_for_review]");
    expect(text.split(CONDITION)).toHaveLength(jobs + 1);
    expect(text).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
  });
  it("version-check tourne partout, brouillon compris", () => {
    expect(readFileSync(".github/workflows/version-check.yml", "utf8")).not.toContain("draft");
  });
});
