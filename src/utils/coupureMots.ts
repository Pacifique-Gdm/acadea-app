/** Textes justifiés (25/12/2026, styles/textesJustifies.css) : les mots sont coupés en français pour éviter les grands trous,
 * mais JAMAIS un nom de personne, un matricule ou un numéro de série. Le navigateur, lui, coupe aussi les noms.
 * Donc : aucun mot n'est coupé par défaut ; `data-coupe` (posé ici) le permet seulement pour un texte sans nom possible,
 * c'est-à-dire sans mot à majuscule ailleurs qu'au début d'une phrase, sauf les mots connus d'Acadéa. */

const TEXTES = "p, dd, .acadea-notice__text, [data-texte]";

/** Mots à majuscule qui ne sont jamais un nom de personne. Dans le doute, ne rien ajouter : le texte est seulement moins coupé. */
const CONNUS = new Set(("acadéa administrateur administrateurs administratif administratifs direction directeur directeurs directrice coordination coordinateur coordinateurs sous-coordinateur "
  + "coordinations enseignant enseignants secrétaire secrétariat caissier caissiers préfet conseiller conseillers parent parents tuteurs élève élèves "
  + "école écoles maternelle primaire secondaire humanités contrôle accueil menu message messagerie profil statistiques horaire horaires "
  + "sous-coordination sous-coordinations cteb "
  + "super utilisez charger configuration discipline études excel internet android iphone chrome safari lundi mardi mercredi jeudi vendredi samedi dimanche").split(" "));

/** Mot connu, ou sigle de 2 ou 3 lettres (PDF, FC, USD). */
const connu = (mot: string) => CONNUS.has(mot.toLocaleLowerCase("fr")) || /^\p{Lu}{2,3}$/u.test(mot);

/** Vrai si aucun mot du texte ne peut être un nom de personne, un matricule ou un numéro. */
export function texteSansNom(texte: string | null | undefined): boolean {
  const mots = [...(texte ?? "").matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu)];
  return mots.every((mot, rang) => {
    const brut = mot[0];
    if (/\p{L}/u.test(brut) && /\p{N}/u.test(brut)) return false; // matricule, numéro de série
    // « L'élève », « d'Acadéa » : le mot qui suit l'apostrophe compte seul.
    const parts = brut.split(/['’]/), nu = parts[parts.length - 1];
    if (!/\p{Lu}/u.test(nu)) return true;
    if (connu(nu)) return true;
    // Début de phrase : une majuscule normale (« Choisissez »), jamais un mot tout en capitales (« KABONGO »).
    const avant = (texte ?? "").slice(0, mot.index).trimEnd();
    const debut = rang === 0 || /[.!?…]$/.test(avant);
    const suivant = mots[rang + 1]?.[0] ?? "";
    return debut && !/^\p{Lu}{2}/u.test(nu) && (!/^\p{Lu}/u.test(suivant) || connu(suivant));
  });
}

/** Étiquette courte (« ESSAI-h1 · 1ère Sciences », « 1 parent / tuteur ») : pas une phrase, donc jamais étirée. */
export function etiquetteCourte(texte: string | null | undefined, noteSousTitre = false): boolean {
  const net = (texte ?? "").replace(/\s+/g, " ").trim();
  if (!net || /[.!?…]$/.test(net)) return false;
  // Note sous un titre : dès 60 caractères, c'est une phrase, même avec un « · » (« Résultats en lecture seule… · Vos sections : … »).
  // « Solde après paiement : 330,00 FC » : libellé et valeur ; « Motif : … · Montant : … · Date : … » : liste d'informations.
  return net.split(" ").length <= 5 || (/ [·|] /.test(net) && net.length < (noteSousTitre ? 60 : 120)) || net.split(" · ").length >= 4
    || (net.length <= 60 && /^[^:]+:\s*\S*\d\S*(?:\s\S{1,4})?$/.test(net));
}

const FAIT = "(?:(?:ajout|modifi|valid|cré|publi|enregistr|refus|supprim|annul|envoy|corrig|sign|archiv|approuv|demand|génér|clôtur|import|restaur|décid|trait|encaiss|activ|désactiv|bloqu|débloqu|command|pay|exécut|calcul)é|saisi|reçu|établi|ouvert|fermé)(?:e|s|es)?";
const LIGNE_INFO = new RegExp(`^(?:${FAIT}\\s*(?::\\s*)?(?:par|le)\\s|(?:[\\p{L}’']+\\s+){0,3}${FAIT}\\s*(?::.{0,40}?|par\\s.{1,80}?)?,?\\s*le\\s+\\d|(?:dernière\\s+)?(?:modification|mise à jour)\\s*(?::\\s*)?(?:par|le)\\s)`, "iu");

/** Petite ligne d'information « Ajouté par… le… », « Modifié par… le… », « Validée par… le… » (exception de Pacifique, 25/12/2026) :
 * alignée à gauche, jamais étirée. Une vraie phrase (« La demande a été envoyée le 12… ») reste justifiée. */
export function ligneInfo(texte: string | null | undefined): boolean {
  const net = (texte ?? "").replace(/\s+/g, " ").trim();
  return net.length <= 160 && !/[.!?…]\s+\p{Lu}/u.test(net) && !/^.{0,40}?\b(?:a|ont|est|sont|sera|seront|été)\s/iu.test(net) && LIGNE_INFO.test(net);
}

/** Pose ou retire `data-coupe`, `data-etiquette` et `data-ligne-info`. Sans effet sur le texte. */
export function applyCoupure(root: ParentNode) {
  root.querySelectorAll(TEXTES).forEach((element) => {
    // Une longue liste ou un cadre entier n'est pas une phrase : seuls ses paragraphes comptent.
    // « sans-coupure » : texte justifié dont les mots restent entiers (Pacifique, 29/12/2026).
    const permis = !element.closest(".sans-coupure") && (element.textContent?.length ?? 0) > 30 && (element.hasAttribute("data-sans-nom") || texteSansNom(element.textContent));
    if (permis !== element.hasAttribute("data-coupe")) element.toggleAttribute("data-coupe", permis);
    const courte = etiquetteCourte(element.textContent, element.classList.contains("note-titre"));
    if (courte !== element.hasAttribute("data-etiquette")) element.toggleAttribute("data-etiquette", courte);
    // Plusieurs lignes « Ajouté par… » / « Modifié par… » dans un même paragraphe : chaque ligne compte.
    const lignes = [...element.children].filter((child) => child.classList.contains("block"));
    const info = ligneInfo(element.textContent) || (lignes.length > 0 && lignes.length === element.childNodes.length && lignes.every((ligne) => ligneInfo(ligne.textContent)));
    if (info !== element.hasAttribute("data-ligne-info")) element.toggleAttribute("data-ligne-info", info);
  });
}

/** Suit les changements de l'écran (regroupés, au plus une fois par image). */
export function startCoupureMots(root: HTMLElement = document.body): () => void {
  if (typeof MutationObserver === "undefined") return () => undefined;
  let frame = 0;
  const run = () => { frame = 0; applyCoupure(root); };
  const observer = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(run); });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  run();
  return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame); };
}
