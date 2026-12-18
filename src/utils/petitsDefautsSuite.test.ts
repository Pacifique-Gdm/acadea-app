import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../api/_lib/firebaseAdmin.js", () => ({ initAdmin: () => { throw Object.assign(new Error("panne"), { code: "internal-panne" }); } }));
vi.mock("../modules/advisors/advisorService", () => ({ useAdvisorData: () => ({}) }));

import { buildCashFlowSummary, cashFlowSentence } from "./cashFlowSummary";
import { PrefectDashboardSection } from "../modules/studies/PrefectDashboardSection";
import { ErrorNotice } from "../components/ui/ErrorNotice";
import { AllocationActionButton } from "../modules/menu/AllocationActionButton";
// @ts-expect-error fichier du serveur sans types
import manageTeacherGrading from "../../api/manage-teacher-grading.js";

// 14/12/2026, suite du petit lot « Petits défauts d'affichage ».
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const phrase = (payments: number, expenses: number, currency: "USD" | "CDF" = "USD") =>
  cashFlowSentence(buildCashFlowSummary([{ date: "2026-12-14", payments, expenses }]), currency);

describe("phrase des dépenses sous « Il reste »", () => {
  it("aucune dépense : phrase simple au lieu de « 0 $ a été dépensé »", () => {
    expect(phrase(100, 0)).toBe("Aucune dépense sur cette période.");
    expect(phrase(1000, 1)).toBe("Moins de 1 $ dépensé sur 100 $ encaissés");
    expect(phrase(1000, 1, "CDF")).toBe("Moins de 1 FC dépensé sur 100 FC encaissés");
  });
  it("les autres cas ne changent pas", () => {
    expect(phrase(100, 20)).toBe("Sur 100 $ encaissés, 20 $ ont été dépensés");
    expect(phrase(100, 1)).toBe("Sur 100 $ encaissés, 1 $ a été dépensé");
  });
});

describe("Accueil du Préfet", () => {
  const titre = (wholeSchool: boolean) => renderToStaticMarkup(createElement(PrefectDashboardSection, {
    uid: "u", schoolId: "s", schoolYearId: "y", wholeSchool, onOpenClassVisits: () => undefined, onOpenOrientationNotes: () => undefined }));
  it("« Pilotage de l'école » quand il couvre toute l'école, sinon « Pilotage de mes sections »", () => {
    expect(titre(true)).toContain(">Pilotage de l&#x27;école</h2>");
    expect(titre(false)).toContain(">Pilotage de mes sections</h2>");
    expect(source("modules/studies/StudyDirectorPortal.tsx")).toContain("wholeSchool={resolveSectionAuthority(user, school).wholeSchool}");
  });

  it("panne du serveur : message clair, plus « Opération de cotation impossible. »", async () => {
    const silence = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const appel = async (action: string) => {
      const reponse = { code: 0, corps: {} as { error?: string }, status(code: number) { this.code = code; return this; }, json(corps: object) { this.corps = corps; return this; } };
      await manageTeacherGrading({ method: "POST", headers: { authorization: "Bearer jeton" }, query: {}, body: { action } } as never, reponse as never);
      return [reponse.code, reponse.corps.error];
    };
    for (const action of ["prefect-dashboard", "prefect-discipline", "prefect-staff", "prefect-payments"]) {
      expect(await appel(action)).toEqual([500, "Le serveur d'Acadéa n'a pas pu préparer ces informations. Réessayez dans un instant."]);
    }
    expect(await appel("grades-publish")).toEqual([500, "Opération de cotation impossible."]);
    silence.mockRestore();
  });
});

describe("hors connexion", () => {
  it("« section inconnue » est écrit une seule fois (dans le message d'erreur)", () => {
    const form = source("components/offline/OfflineDraftForms.tsx");
    expect(form.match(/est inconnue/g)).toHaveLength(1);
    expect(form).toContain("Section de l’élève, à choisir");
  });
});

describe("à 320 px", () => {
  it("un message d'erreur ne laisse jamais « » », « : » ou « ? » seul en début de ligne", () => {
    const html = renderToStaticMarkup(createElement(ErrorNotice, { error: "La classe « Classe passerelle » est inconnue : choisissez-en une." }));
    expect(html).toContain("«\u00a0Classe passerelle\u00a0» est inconnue\u00a0: choisissez-en une.");
    expect(source("components/offline/OfflineDraftForms.tsx")).toContain("{espacesInsecables(message)}");
  });
  it("un nom variable entre guillemets garde ses guillemets sur la même ligne", () => {
    expect(source("modules/menu/SubRubricsPanel.tsx")).toContain("Sous-rubriques de «&nbsp;{rubric.name}&nbsp;»");
    expect(source("modules/control/ControlModule.tsx")).toContain("«&nbsp;{rubric.rubric.name}&nbsp;»&nbsp;: ");
    expect(source("components/students/StudentForm.tsx")).toContain("«&nbsp;{newOption.trim()}&nbsp;»");
  });
  it("exemples de champs : courts, sinon terminés par « … »", () => {
    expect(source("styles.css")).toContain(".input:placeholder-shown { text-overflow: ellipsis; }");
    expect(source("modules/platform/PlatformModule.tsx")).toContain('placeholder="SUPPRIMER ADMINISTRATEUR"');
    expect(source("components/platform/AdCampaignsDrawer.tsx")).toContain('placeholder="Rechercher une école…"');
  });
  // 17/12/2026 (demande de Pacifique) : le mot caché « Chargement... » est remplacé par le chargement officiel en petit,
  // posé sur « PDF » qui garde sa place ; aucun mot coupé (« PDF… » ou la pastille seule si la place manque).
  it("bouton étroit « PDF » : le chargement ne le fait pas déborder et ne coupe aucun mot", () => {
    const html = renderToStaticMarkup(createElement(AllocationActionButton, { children: "PDF", busy: true, busyLabel: "Génération du PDF…", busyShortLabel: "PDF…" }));
    expect(html).toContain("grid-cols-[minmax(0,auto)]");
    expect(html).toContain('data-testid="button-loading"');
    expect(html).not.toContain("Chargement...");
    expect(html).not.toContain("truncate");
  });
});
