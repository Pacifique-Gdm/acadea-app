// Lot 5 (décision de Pacifique, 17/12/2026) : appareil à l'horizontale entre 600 et 1023 px = AFFICHAGE ORDINATEUR.
// La page porte alors la classe `acadea-lateral` (src/utils/affichageLateral.ts). Ce module, passé après Tailwind :
// - recopie chaque bloc « à partir de N px » (N ≤ 1024 : sm, md, lg et les règles de styles.css) sous `html.acadea-lateral`,
//   juste après le bloc d'origine (même ordre) : les styles de l'ordinateur s'appliquent aussi à l'horizontale ;
// - réserve chaque bloc « jusqu'à N px » (N < 1024 : téléphone, tablette en vertical) à `html:not(.acadea-lateral)`.
// Sans la classe (téléphone en vertical, tablette en vertical, ordinateur), le résultat est exactement le même qu'avant.
export const LATERAL = ".acadea-lateral";
const NOT_LATERAL = ":not(.acadea-lateral)";
const DESKTOP = 1024;

const MIN_ONLY = /^(?:screen and )?\(min-width:\s*(\d+(?:\.\d+)?)px\)$/;
const NOT_MIN = /^(?:screen and )?not all and \(min-width:\s*(\d+(?:\.\d+)?)px\)$/;
const WITH_MAX = /^(?:screen and )?(?:\(min-width:\s*\d+(?:\.\d+)?px\) and )?\(max-width:\s*(\d+(?:\.\d+)?)px\)$/;

/** Ajoute la condition (classe) devant un sélecteur : html.x …, :root.x … ou html.x <sélecteur>. */
export function scopeSelector(selector, condition) {
  const trimmed = selector.trim();
  if (/^html(?![\w-])/.test(trimmed)) return `html${condition}${trimmed.slice(4)}`;
  if (trimmed.startsWith(":root")) return `:root${condition}${trimmed.slice(5)}`;
  return `html${condition} ${trimmed}`;
}

function insideKeyframes(rule) {
  return rule.parent?.type === "atrule" && /keyframes$/i.test(rule.parent.name);
}

function scopeRules(container, condition) {
  container.walkRules((rule) => {
    if (insideKeyframes(rule)) return;
    rule.selectors = rule.selectors.map((selector) => scopeSelector(selector, condition));
  });
}

/** Rôle d'un bloc @media : "desktop" (à recopier), "narrow" (à réserver au vertical) ou null (inchangé). */
export function mediaKind(params) {
  const text = params.trim().replace(/\s+/g, " ");
  const min = text.match(MIN_ONLY);
  if (min) return Number(min[1]) <= DESKTOP ? "desktop" : null;
  const notMin = text.match(NOT_MIN);
  if (notMin) return Number(notMin[1]) <= DESKTOP ? "narrow" : null;
  const max = text.match(WITH_MAX);
  if (max) return Number(max[1]) < DESKTOP ? "narrow" : null;
  return null;
}

export default function affichageLateral() {
  return {
    postcssPlugin: "acadea-affichage-lateral",
    OnceExit(root) {
      const narrow = [], desktop = [];
      root.walkAtRules("media", (atRule) => {
        const kind = mediaKind(atRule.params);
        if (kind === "narrow") narrow.push(atRule);
        if (kind === "desktop") desktop.push(atRule);
      });
      // D'abord le vertical (sur place), puis la recopie de l'ordinateur : un bloc « téléphone » rangé dans un bloc
      // « ordinateur » reste ainsi inactif à l'horizontale.
      for (const atRule of narrow) scopeRules(atRule, NOT_LATERAL);
      for (const atRule of desktop) {
        const copy = atRule.clone();
        if (!copy.nodes.length) continue;
        scopeRules(copy, LATERAL);
        atRule.after(copy.nodes);
      }
    },
  };
}
affichageLateral.postcss = true;

