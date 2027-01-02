/** Textes justifiés (styles/textesJustifies.css) : repère les étiquettes courtes et les lignes « Ajouté par… le… », jamais étirées.
 * Depuis le 29/12/2026 (Pacifique), aucun mot n'est coupé automatiquement : il n'y a plus de marque de coupure. */

const TEXTES = "p, dd, .acadea-notice__text, [data-texte]";

/** Coupures permises dans UN texte, avec des tirets invisibles (\u00AD) : ils ne se voient que si le mot passe à la ligne, sur tous les
 * appareils. Exception de Pacifique (01/01/2027) pour le cadre « Cette heure est utilisée… » seulement ; partout ailleurs, aucun mot coupé.
 * `mots` : chaque mot écrit avec ses tirets (« pu-bli-ca-tion »). */
export function avecCoupures(texte: string, mots: string): string {
  const coupes = new Map(mots.split(" ").map((mot) => [mot.replaceAll("-", ""), mot.replaceAll("-", "\u00AD")]));
  return texte.replace(/\p{L}+/gu, (mot) => coupes.get(mot) ?? mot);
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

const FAIT = "(?:(?:ajout|modifi|valid|cré|publi|enregistr|refus|supprim|annul|envoy|corrig|sign|archiv|approuv|demand|génér|clôtur|import|restaur|décid|trait|encaiss|activ|désactiv|bloqu|débloqu|command|pay|exécut|calcul|prépar|commenc)é|saisi|reçu|établi|ouvert|fermé)(?:e|s|es)?";
const LIGNE_INFO = new RegExp(`^(?:${FAIT}\\s*(?::\\s*)?(?:par|le)\\s|(?:[\\p{L}’']+\\s+){0,3}${FAIT}\\s*(?::.{0,40}?|par\\s.{1,80}?)?,?\\s*le\\s+\\d|(?:dernière\\s+)?(?:modification|mise à jour)\\s*(?::\\s*)?(?:par|le)\\s)`, "iu");

/** Petite ligne d'information « Ajouté par… le… », « Modifié par… le… », « Validée par… le… » (exception de Pacifique, 25/12/2026) :
 * alignée à gauche, jamais étirée. Une vraie phrase (« La demande a été envoyée le 12… ») reste justifiée. */
export function ligneInfo(texte: string | null | undefined): boolean {
  const net = (texte ?? "").replace(/\s+/g, " ").trim();
  return net.length <= 160 && !/[.!?…]\s+\p{Lu}/u.test(net) && !/^.{0,40}?\b(?:a|ont|est|sont|sera|seront|été)\s/iu.test(net) && LIGNE_INFO.test(net);
}

/** Pose ou retire `data-etiquette` et `data-ligne-info`. Sans effet sur le texte. */
export function applyCoupure(root: ParentNode) {
  root.querySelectorAll(TEXTES).forEach((element) => {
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
