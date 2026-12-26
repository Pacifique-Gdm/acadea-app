import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { StaffLeaveCard } from "../../services/provisioning";
import { LEAVE_TYPE_OPTIONS, datesText, leaveDatesText, leavePdfSection, leaveTypeText, parentPauseText, progressText, traceText } from "./leaveView";

const leave = (extra: Partial<StaffLeaveCard> = {}): StaffLeaveCard => ({ id: "l", personId: "p", personName: "Tshala Mbombo Grâce", personFunction: "Secrétaire", from: "2027-01-08", to: "2027-01-08", status: { state: "upcoming", inDays: 14, total: 1 }, ...extra });
const unavailable = leave({ kind: "unavailability", startTime: "10:00", endTime: "12:00" });

describe("textes de « Vacances et congés » (maquette acceptée le 25/12/2026)", () => {
  it("types : la liste de Pacifique, « Mariage » s'écrit « Autre : mariage »", () => {
    expect(LEAVE_TYPE_OPTIONS.map((item) => item.label)).toEqual(["Maternité", "Maladie", "Accident", "Congé de reconstruction (perte d'un être cher)", "Autre"]);
    expect(leaveTypeText(leave({ type: "other", reason: "mariage" }))).toBe("Autre : mariage");
    expect(leaveTypeText(leave())).toBe("En congé");
    expect(leaveTypeText(unavailable)).toBe("Indisponibilité");
  });
  it("dates, avancement et auteur", () => {
    expect([datesText(leave()), leaveDatesText(unavailable), leaveDatesText({ ...unavailable, startTime: undefined })]).toEqual(["08/01/2027 · un seul jour", "08/01/2027 · de 10:00 à 12:00", "08/01/2027 · toute la journée"]);
    expect([progressText({ state: "upcoming", inDays: 1, total: 1 }), progressText({ state: "current", day: 2, total: 12 }), progressText({ state: "ended", total: 97 })]).toEqual(["Commence demain", "jour 2 sur 12", "97 jours"]);
    expect(traceText("Ajouté", { name: "Mukendi Alain", function: "Administrateur" }, "2026-12-15T23:30:00Z", "Africa/Lubumbashi")).toBe("Ajouté par Mukendi Alain, Administrateur, le 16/12/2026");
    expect(parentPauseText({ section: "Primaire", from: "2026-12-24", to: "2027-01-04", resume: "2027-01-05" })).toBe("Du 24/12/2026 au 04/01/2027, reprise le 05/01/2027");
  });
  it("PDF : le type et le motif seulement s'ils ont été envoyés par le serveur", () => {
    const pdf = (item: StaffLeaveCard) => JSON.stringify(leavePdfSection({ pauses: [], leaves: [item] }, "leaves"));
    expect(pdf(leave({ type: "sickness", reason: "opération" }))).toContain("Maladie : opération");
    expect(pdf(leave())).toContain("En congé");
    expect(pdf(leave())).not.toContain("motif");
    expect(pdf(unavailable)).toContain("Indisponibilité, de 10:00 à 12:00");
  });
  it("vrais onglets soulignés sous le titre ; « Ajouté par » aligné à gauche ; aucun bouton en lecture seule", () => {
    const drawer = readFileSync(new URL("./SchoolLeaveDrawer.tsx", import.meta.url), "utf8");
    const tabs = drawer.slice(drawer.indexOf('role="tablist"'), drawer.indexOf("</ButtonBar></div>;"));
    expect(tabs).toContain("border-b-[3px]");
    expect(tabs).not.toMatch(/bg-ink|rounded/);
    expect(drawer).toMatch(/text-left text-xs text-slate-600" data-leave-trace/);
    expect(drawer).toContain("const tabs = view?.leaves && !form &&");
    expect(drawer).toContain("item.kind ? { busy: false, timeZone }");
  });
  it("chaque Menu a l'outil ; le Calendrier scolaire n'existe plus", () => {
    for (const path of ["menu/MenuModule", "secretary/SecretaryMenuModule", "discipline/DisciplinePortal", "studies/StudyDirectorPortal", "advisors/PedagogicalAdvisorPortal", "advisors/OrientationAdvisorPortal", "teacher/TeacherPortal", "parent/ParentPortal"]) {
      const source = readFileSync(new URL(`../${path}.tsx`, import.meta.url), "utf8");
      expect(source, path).toContain("schoolLeaveTool(school");
      expect(source, path).not.toContain("Calendrier scolaire");
    }
  });
});
