// 8/12/2026 — écran de chargement : boule, vrai « A » du logo et phrase qui dit ce qui va s'afficher ;
// historique des paiements : blocs gris pendant le chargement.
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { pdfLoadingSplashHtml } from "../../utils/pdf";
import { DEFAULT_LOADING_PHRASE, loadingPhrase, publishLoadingPhrase } from "../../utils/loadingPhrase";
import { AcadeaSplash } from "./AcadeaSplash";
import { ACADEA_SPLASH_A_SVG, ACADEA_WORDMARK_SVG } from "./acadeaWordmark";
import { ArrearsSkeleton, PaymentListSkeleton } from "./Skeleton";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const page = read("../../../index.html");
const root = page.slice(page.indexOf('<div id="root">'), page.indexOf("</body>"));
const splash = () => renderToStaticMarkup(createElement(AcadeaSplash));
afterEach(() => { publishLoadingPhrase(DEFAULT_LOADING_PHRASE); });

describe("écran de chargement", () => {
  it("avant le code, dans l'application et pour les PDF : anneaux et « A » du logo, sans mot Acadéa ni slogan", () => {
    for (const html of [root, splash(), pdfLoadingSplashHtml()]) {
      for (const part of ["acadea-splash__ring--outer", "acadea-splash__ring--inner", ACADEA_SPLASH_A_SVG]) expect(html).toContain(part);
      expect(html).not.toMatch(/--i:1|acadea-tagline|La gestion scolaire/);
    }
  });

  it("le « A » est celui du logo officiel (lettre, livre, chapeau), en vraies couleurs, sans déformation", () => {
    const paths = ACADEA_SPLASH_A_SVG.match(/<path[^>]*>/g)!;
    expect(paths).toHaveLength(3);
    for (const path of paths) expect(ACADEA_WORDMARK_SVG).toContain(path);
    expect(ACADEA_SPLASH_A_SVG).not.toContain("preserveAspectRatio");
    for (const color of ["acadea-A", "acadea-pages", "acadea-toque"]) expect(page.slice(0, page.indexOf('<div id="root">'))).toContain(`id="${color}"`);
    expect(page).not.toMatch(/html[^\n]*\.acadea-splash__core/);
  });

  it("phrase en fondu, sur une seule ligne, immobile si l'appareil demande moins d'animations", () => {
    expect(root).toContain('<p class="acadea-splash__phrase">Chargement…</p>');
    expect(page).toMatch(/\.acadea-splash__phrase \{[^}]*white-space: nowrap;[^}]*animation: acadea-phrase/);
    expect(page).toContain("@keyframes acadea-phrase { 50% { opacity: 0.45; } }");
    expect(page).toContain(".acadea-splash__ring, .acadea-splash__phrase { animation: none; }");
    expect(pdfLoadingSplashHtml()).toContain("Préparation du PDF…");
  });

  it("la phrase suit la page ; page inconnue : « Chargement… »", () => {
    expect(loadingPhrase({ route: "/login" })).toBe("Chargement…");
    expect(loadingPhrase({ route: "/dashboard", role: "inconnu" })).toBe("Chargement…");
    expect(loadingPhrase({ route: "/dashboard", role: "school_admin", tab: "inconnu" })).toBe("Chargement…");
    expect(loadingPhrase({ route: "/dashboard", role: "parent", tab: "dashboard" })).toBe("Chargement de vos enfants…");
    expect(loadingPhrase({ route: "/dashboard", role: "school_admin", tab: "dashboard" })).toBe("Ouverture du tableau de bord…");
    expect(loadingPhrase({ route: "/dashboard", role: "cashier", tab: "control" })).toBe("Chargement des paiements…");
    expect(loadingPhrase({ route: "/platform" })).toBe("Ouverture du tableau de bord…");
    expect(loadingPhrase({ route: "/admin/eleves/x", role: "school_admin", tab: "students" })).toBe("Chargement de la fiche de l'élève…");
    expect(loadingPhrase({ route: "/login", push: "message" })).toBe("Ouverture de votre message…");
  });

  it("l'écran montré pendant l'arrivée du code d'une page reprend la phrase de cette page", () => {
    publishLoadingPhrase("Chargement de vos enfants…");
    expect(splash()).toContain('<p class="acadea-splash__phrase">Chargement de vos enfants…</p>');
  });
});

describe("écran de chargement : aucune attente ajoutée", () => {
  it("aucun minuteur ; l'écran suivant reprend l'heure de départ de celui déjà affiché", () => {
    const source = read("./AcadeaSplash.tsx");
    expect(source).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|await |animationend|onAnimation/);
    expect(source).toContain("animation.startTime = start;");
  });
});

describe("historique des paiements pendant le chargement", () => {
  const parent = read("../../modules/parent/ParentPortal.tsx");
  const staff = read("../personnel/StaffChildrenContent.tsx");

  it("arriérés : blocs gris flous avec reflet, à la place de la ligne qui tourne", () => {
    const html = renderToStaticMarkup(createElement(ArrearsSkeleton));
    expect(html).toContain("acadea-shimmer");
    expect(html).toContain("blur-");
    expect(parent).toContain("{childArrears.loading && <ArrearsSkeleton />}");
    expect(parent).not.toContain("Recherche d'arriérés");
  });

  it("paiements : « Aucun paiement enregistré. » seulement après la fin du chargement", () => {
    expect(renderToStaticMarkup(createElement(PaymentListSkeleton))).not.toContain("Aucun paiement");
    expect(parent).toContain('{payments.length === 0 && (paymentsLoading ? <PaymentListSkeleton /> : <p className="text-sm text-slate-500">Aucun paiement enregistré.</p>)}');
    expect(staff).toContain('{sorted.length === 0 && (loading ? <PaymentListSkeleton /> : <p className="text-sm text-slate-500">Aucun paiement enregistré.</p>)}');
    expect(read("../../App.tsx")).toContain("paymentsLoading={isRefreshing}");
  });
});
