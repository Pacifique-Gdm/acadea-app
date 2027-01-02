// Outil des tests seulement : lit le code des écrans et trouve chaque rangée de filtres ou de boutons.
// Un « contrôle » est un bouton, un lien, une liste, une date, un champ, une case ou un téléchargement.
import ts from "typescript";

export type Kind = "bouton" | "lien" | "liste" | "date" | "champ" | "case" | "texte" | "pdf";
type Layout = "barre" | "ligne" | "suite" | "empilée";
export type Row = { file: string; line: number; key: string; bar: boolean };
export type Finding = { file: string; line: number; key: string };
type El = ts.JsxElement | ts.JsxSelfClosingElement;
type Out = { node: El; file: string; repeated: boolean; seen: Set<string> };
type Control = { kind: Kind; node: El; repeated: boolean };

const isEl = (node: ts.Node): node is El => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
const opening = (el: El) => ts.isJsxElement(el) ? el.openingElement : el;
const tagOf = (el: El) => opening(el).tagName.getText();
const attr = (el: El, name: string) => {
  for (const part of opening(el).attributes.properties) if (ts.isJsxAttribute(part) && part.name.getText() === name) return part.initializer?.getText() ?? "true";
  return "";
};
/** « !phone && … » et le B de « phone ? A : B » : jamais montré au téléphone. */
const tabletOnly = (node: ts.Node) => (ts.isBinaryExpression(node.parent) && node.parent.right === node && node.parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && /^!(phone|onPhone)( &&|$)/.test(node.parent.left.getText()))
  || (ts.isConditionalExpression(node.parent) && node.parent.whenFalse === node && /^(phone|onPhone)$/.test(node.parent.condition.getText()));
const clean = (text: string) => text.replace(/\s+/g, " ").trim();

/** Ce qui est écrit dans un élément. `shown` : seulement ce que l'œil voit au téléphone (ni texte caché, ni icône, ni attribut). */
function wording(root: ts.Node, shown: boolean) {
  let text = "";
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttributes(node)) return;
    if (shown && isEl(node) && node !== root && /(^|[\s"'`])((max-(sm|md):)?(sr-only|hidden))(?=[\s"'`]|$)/.test(attr(node, "className"))) return;
    if (ts.isJsxText(node)) text += ` ${node.text}`;
    else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) { if (!ts.isBinaryExpression(node.parent) || node.parent.right === node) text += ` ${node.text}`; }
    else if (ts.isTemplateExpression(node)) text += ` ${node.head.text}…${node.templateSpans.map((span) => span.literal.text).join("…")}`;
    else ts.forEachChild(node, visit);
  };
  if (ts.isJsxElement(root)) root.children.forEach(visit);
  return clean(text);
}

function kindOf(el: El): Kind | "" {
  const tag = tagOf(el), name = attr(el, "className");
  // Champ de date commun sans nom au-dessus : il remplace un simple <input type="date"> (01/01/2027).
  if (tag === "FrenchDateField" && !attr(el, "label")) return "date";
  if (tag === "PdfButton") return "pdf";
  if (/^(button|IconButton|IconHintButton)$/.test(tag) || /"(button|tab)"/.test(attr(el, "role"))) return isDownload(el) ? "pdf" : "bouton";
  if (tag === "select") return "liste";
  if (tag === "textarea") return "texte";
  if (tag === "a") return "lien";
  if (tag === "summary") return "bouton";
  if (tag !== "input") return "";
  const type = attr(el, "type").replace(/["']/g, "");
  if (type === "hidden" || (type === "file" && /sr-only|hidden/.test(name))) return "";
  return /^(date|month|time)$/.test(type) ? "date" : /^(checkbox|radio)$/.test(type) ? "case" : "champ";
}
const spoken = (el: El) => clean(["aria-label", "title", "label"].map((name) => attr(el, name)).join(" "));
const isDownload = (el: El) => /<Download\b|pdf-export-button/.test(el.getText()) || /\bPDF\b/.test(spoken(el));

/** Taille de texte propre à l'écran, au téléphone, dans une barre. « sm:text-… » ne concerne que l'ordinateur ; la barre impose déjà 14 px. */
const OWN_FONT = /fontSize|--button-text-size|(^|[\s"'`])(![\w-]*|max-(sm|md|lg|\[[\d.]+px\]):!?)text-(xs|sm|base|\w*xl|lg|\[[\d.]+(px|rem|em)\])/;
/** La valeur d'un champ à remplir vient d'un brouillon ; celle d'un filtre, d'un choix d'affichage. */
const DRAFT = /\.\.\.|draft|form\b|input\.|edit|new[A-Z]|amount|password|Name\b|phone|email|reason|motif|confirm|phrase/i;

export function scan(sources: Record<string, string>) {
  const files = Object.entries(sources).map(([file, code]) => ({ file, tree: ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX) }));
  type Def = { body: ts.Node; scope: ts.Node; file: string };
  const local = new Map<string, Def[]>(), shared = new Map<string, Def[]>();
  const add = (map: Map<string, Def[]>, key: string, def: Def) => { const list = map.get(key); if (list) list.push(def); else map.set(key, [def]); };
  for (const { file, tree } of files) {
    const visit = (node: ts.Node) => {
      const body = ts.isFunctionDeclaration(node) ? node.body : ts.isVariableDeclaration(node) ? node.initializer : undefined;
      const name = (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) && node.name && ts.isIdentifier(node.name) ? node.name.text : "";
      if (body && name) {
        let scope: ts.Node = node.parent;
        while (!ts.isBlock(scope) && !ts.isSourceFile(scope) && !ts.isFunctionLike(scope)) scope = scope.parent;
        add(local, `${file}#${name}`, { body, scope, file });
        if (/^[A-Z]/.test(name)) add(shared, name, { body, scope, file });
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }

  // Éléments qu'une expression peut afficher, à travers les conditions, les listes et les variables.
  const outs = (node: ts.Node | undefined, file: string, seen: Set<string>, repeated: boolean): Out[] => {
    if (!node) return [];
    if (isEl(node)) return tagOf(node) === "Fragment" ? kids(node, file, seen, repeated) : [{ node, file, repeated, seen }];
    if (ts.isJsxFragment(node)) return kids(node, file, seen, repeated);
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isJsxExpression(node)) return outs(node.expression, file, seen, repeated);
    // « !phone && … » et « phone ? A : B » (usePhone) : ce qui n'existe qu'à partir de la tablette n'est pas une rangée du téléphone.
    if (ts.isConditionalExpression(node) && /^(phone|onPhone)$/.test(node.condition.getText())) return outs(node.whenTrue, file, seen, repeated);
    if (ts.isBinaryExpression(node) && /^!(phone|onPhone)( &&|$)/.test(node.left.getText())) return [];
    if (ts.isConditionalExpression(node)) return [...outs(node.whenTrue, file, seen, repeated), ...outs(node.whenFalse, file, seen, repeated)];
    if (ts.isBinaryExpression(node)) return [...outs(node.left, file, seen, repeated), ...outs(node.right, file, seen, repeated)];
    if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((item) => outs(item, file, seen, repeated));
    if (ts.isCallExpression(node)) {
      const method = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : "";
      const inner = node.arguments.flatMap((item) => ts.isArrowFunction(item) || ts.isFunctionExpression(item) ? outs(item, file, seen, repeated || /^(map|flatMap)$/.test(method)) : []);
      return ts.isIdentifier(node.expression) ? [...inner, ...named(node.expression, file, seen, repeated)] : inner;
    }
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return outs(node.body, file, seen, repeated);
    if (ts.isBlock(node)) {
      const found: Out[] = [];
      const visit = (child: ts.Node) => { if (ts.isReturnStatement(child)) found.push(...outs(child.expression, file, seen, repeated)); else if (!ts.isFunctionLike(child)) ts.forEachChild(child, visit); };
      ts.forEachChild(node, visit);
      return found;
    }
    return ts.isIdentifier(node) ? named(node, file, seen, repeated) : [];
  };
  const named = (at: ts.Identifier, file: string, seen: Set<string>, repeated: boolean): Out[] => {
    const key = `${file}#${at.text}`;
    if (seen.has(key)) return [];
    const near = (local.get(key) ?? []).filter(({ scope }) => scope.getStart() <= at.getStart() && at.end <= scope.end).sort((a, b) => a.scope.getWidth() - b.scope.getWidth())[0];
    return near ? outs(near.body, file, new Set(seen).add(key), repeated) : [];
  };
  const kids = (node: El | ts.JsxFragment, file: string, seen: Set<string>, repeated: boolean): Out[] =>
    ts.isJsxSelfClosingElement(node) ? [] : node.children.flatMap((child) => outs(child, file, seen, repeated));

  /** Contrôles montrés par un élément, à travers les composants de l'application. */
  const controls = ({ node, file, repeated, seen }: Out, depth = 0, stack: string[] = []): Control[] => {
    const kind = kindOf(node);
    if (kind) return [{ kind, node, repeated }];
    // La case et son petit calendrier sont UN contrôle, une date.
    if (tagOf(node) === "FrenchDateField") return [{ kind: "date", node, repeated }];
    const tag = tagOf(node), own = kids(node, file, seen, repeated).flatMap((child) => controls(child, depth, stack));
    if (!/^[A-Z]\w*$/.test(tag) || tag === "ButtonBar" || stack.includes(tag) || depth > 3) return own;
    const defs = shared.get(tag) ?? [], def = defs.find((item) => item.file === file) ?? defs[0];
    return def ? [...own, ...outs(def.body, def.file, new Set(), repeated).flatMap((child) => controls(child, depth + 1, [...stack, tag]))] : own;
  };

  /** Un composant qui met ses enfants dans la barre commune (TwoButtons) vaut la barre elle-même. */
  const wrapsBar = new Set([...shared].filter(([, defs]) => defs.some(({ body }) => /<ButtonBar\b[^]*\{children\}/.test(body.getText()))).map(([name]) => name));
  const isBar = (el: El) => tagOf(el) === "ButtonBar" || wrapsBar.has(tagOf(el));
  /** Classes d'un élément ; une constante du fichier, ou importée d'un autre (« BUTTON_ROW »), est remplacée par son texte. */
  const classes = (el: El, file: string) => attr(el, "className").replace(/\b[A-Za-z_]\w*\b/g, (word) => {
    const body = (local.get(`${file}#${word}`) ?? (/^[A-Z][A-Z\d_]+$/.test(word) ? shared.get(word) : undefined))?.[0]?.body;
    return body && (ts.isStringLiteral(body) || ts.isNoSubstitutionTemplateLiteral(body)) ? `"${body.text}"` : word;
  });
  /** Tout ce qu'un composant montre est déjà dans une barre (SchoolPdfControls) : il vaut une barre posée dans la rangée. */
  const barred = ({ node, file, seen }: Out, depth = 0): boolean => {
    if (isBar(node)) return true;
    if (kindOf(node) || depth > 3) return false;
    const def = /^[A-Z]/.test(tagOf(node)) ? (shared.get(tagOf(node)) ?? []).find((item) => item.file === file) ?? shared.get(tagOf(node))?.[0] : undefined;
    const parts = (def ? outs(def.body, def.file, new Set(), false) : kids(node, file, seen, false)).filter((part) => isBar(part.node) || controls(part).length);
    return parts.length > 0 && parts.every((part) => barred(part, depth + 1));
  };
  const layoutOf = (el: El, file: string): Layout => {
    if (isBar(el)) return "barre";
    const name = classes(el, file), all = opening(el).attributes.getText();
    if (/data-(page-line|drawer-line|barre-haut|line-group|drawer-line-group)|equal-row/.test(all)) return "ligne";
    if (/(^|[\s"'`{])(inline-)?flex(?![\w-])/.test(name) && !/(^|[\s"'`])flex-col\b/.test(name)) return "ligne";
    if (/gridTemplateColumns|gridAutoFlow/.test(attr(el, "style"))) return "ligne";
    if (/grid-cols-(?!1\b)|grid-flow-col|auto-cols-|:flex-row|:flex\b|\bbutton-pair\b/.test(name)) return "ligne";
    if (/(^|[\s"'`])(grid|flex-col|space-y-\S+)(?=[\s"'`]|$)/.test(name)) return "empilée";
    return "suite";
  };
  const label = ({ kind, node }: Control) => {
    let text = clean(attr(node, "aria-label") || attr(node, "placeholder") || "").replace(/^\{?["'`]|["'`]\}?$/g, "") || (tagOf(node) === "PdfButton" ? "PDF" : wording(node, false)) || clean(attr(node, "title") || attr(node, "name") || attr(node, "value") || attr(node, "checked") || attr(node, "onClick"));
    if (kind === "liste" && !attr(node, "aria-label")) text = clean(attr(node, "value") || attr(node, "onChange"));
    return text.slice(0, 40).trim();
  };

  const seenRows: (Row & { start: number; end: number })[] = [], silentPdf: Finding[] = [], ownFont: Finding[] = [];
  for (const { file, tree } of files) {
    const visit = (node: ts.Node, inBar: boolean, inForm: boolean) => {
      if (tabletOnly(node)) return;
      if (isEl(node)) {
        const tag = tagOf(node), kind = kindOf(node), line = tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        if (kind === "pdf" && tag !== "PdfButton" && !/[A-Za-zÀ-ÿ…]/.test(wording(node, true))) silentPdf.push({ file, line, key: label({ kind, node, repeated: false }) });
        if (!kind && ts.isJsxSelfClosingElement(node) && attr(node, "icon") && !/PDF/.test(attr(node, "word")) && /\bPDF\b/.test(spoken(node))) silentPdf.push({ file, line, key: spoken(node).replace(/"/g, "") });
        if (/^(form|FormPanel)$/.test(tag)) inForm = true;
        const layout = layoutOf(node, file), bar = layout === "barre";
        if ((bar || inBar) && OWN_FONT.test(classes(node, file) + attr(node, "style"))) ownFont.push({ file, line, key: clean(attr(node, "className") + attr(node, "style")).slice(0, 80) });
        if (!inBar && !kind && !/^(select|table|thead|tbody|tr|svg|option)$/.test(tag)) {
          // Une barre déjà posée dans la rangée ne compte pas : reste-t-il à côté d'elle plus d'un contrôle (la recherche) ?
          const slots = kids(node, file, new Set(), false).filter((child) => bar || !barred(child)).map((child) => ({ child, found: controls(child) })).filter(({ found }) => found.length);
          const all = slots.flatMap(({ found }) => found), direct = slots.filter(({ found }) => found.length === 1);
          const twice = ({ child, found }: (typeof slots)[number]) => child.repeated || (/^[A-Z]/.test(tagOf(child.node)) && found.length === 1 && found[0].repeated);
          // Un cadre qui contient d'autres rangées n'en est pas une, sauf s'il porte lui-même un filtre ou deux boutons.
          const alone = slots.map(({ child }) => kindOf(child.node)).filter(Boolean);
          const count = (list: typeof slots) => list.reduce((sum, slot) => sum + (twice(slot) ? 2 : 1), 0);
          const draft = (item: Control) => inForm || DRAFT.test(attr(item.node, "value") + attr(item.node, "checked") + attr(item.node, "onChange"));
          const isRow = bar ? all.length > 0
            : layout === "ligne" ? count(slots) >= 2 && (slots.every(({ found }) => found.length <= 2) || alone.length >= 2 || alone.some((kind) => /liste|date|pdf/.test(kind)))
              : layout === "suite" ? count(direct) >= 2 && slots.length > 1 && !direct.every(({ child }) => /(^|[\s"'`])(w-full|block|grid|absolute)(?=[\s"'`]|$)/.test(attr(child.node, "className")))
                : direct.filter(({ found }) => /liste|date/.test(found[0].kind) && !draft(found[0])).length >= 2;
          if (isRow) seenRows.push({ start: node.getStart(), end: node.end, file, line, bar, key: [...new Set(all.map((item) => `${item.kind} ${label(item)}`.trim()))].slice(0, 6).join(" · ") });
        }
        if (bar) inBar = true;
      }
      ts.forEachChild(node, (child) => visit(child, inBar, inForm));
    };
    ts.forEachChild(tree, (child) => visit(child, false, false));
  }
  // Un cadre qui ne montre que la rangée qu'il contient n'est pas une deuxième rangée : une exception sur le cadre cacherait la vraie.
  const rows = seenRows.filter((row) => !seenRows.some((inner) => inner !== row && inner.file === row.file && inner.key === row.key && inner.start > row.start && inner.end <= row.end))
    .map(({ file, line, key, bar }): Row => ({ file, line, key, bar }));
  return { rows, silentPdf, ownFont };
}

/** Écrans écrits en texte HTML dans un fichier .ts (l'aperçu PDF) : chaque cadre d'au moins deux contrôles, barre s'il porte « data-button-bar ». */
export function scanHtml(sources: Record<string, string>): Row[] {
  return Object.entries(sources).flatMap(([file, code]) => [...code.matchAll(/<(div|p|span|nav|section|footer|header)\b([^>]*)>((?:(?!<\/?\1\b)[^])*)<\/\1>/g)].flatMap((found) => {
    const items = [...found[3].matchAll(/<(button|a|select|input)\b[^>]*>([^<]*)/g)];
    return items.length < 2 ? [] : [{ file, line: code.slice(0, found.index).split("\n").length, bar: /\bdata-button-bar\b/.test(found[2]), key: items.map((item) => clean(`${item[1]} ${item[2]}`)).join(" · ") }];
  }));
}
