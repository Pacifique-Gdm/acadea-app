import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatDateAtHour, payrollJobTitleText, personFunctionLabel, roleLabel } from "./roleLabels";
import { studyFunctionLabel } from "./studyFunction";
import { administrativeSenderDetails, sentMessageRecipientLabel } from "./administrativeSender";
import { supportHistoryActionLabel, supportPersonFonction } from "../modules/menu/supportPersonnel";
import { administrativeRecipientLabel } from "../modules/messages/administrativeRecipientSelection";
import { staffPersonLabel } from "../services/feeAllocation";
import type { AppUser, Message } from "../types";

const NBSP = String.fromCharCode(0xa0); // espace insécable

// 01/12/2026 (maquette validée par Pacifique) : Historique des Cas sociaux lisible, vraie fonction de la
// Direction des études partout, « Directeur de discipline » avec un d minuscule. Affichage seulement.

describe("Historique des Cas sociaux en français", () => {
  it("écrit chaque opération en français, jamais le code anglais", () => {
    expect(supportHistoryActionLabel("create")).toBe("Prise en charge créée");
    expect(supportHistoryActionLabel("cancel")).toBe("Prise en charge annulée");
    expect(supportHistoryActionLabel("update")).toBe("Prise en charge modifiée");
    expect(supportHistoryActionLabel("expire")).toBe("Prise en charge expirée");
    expect(supportHistoryActionLabel("validity-update")).toBe("Clôture modifiée");
    expect(supportHistoryActionLabel("responsible")).toBe("Responsable indiqué");
    expect(supportHistoryActionLabel("inconnue")).toBe("Opération enregistrée");
  });

  it("écrit le rôle en français : (Administrateur), (Caissier), (Automatique)", () => {
    expect(roleLabel("school_admin")).toBe("Administrateur");
    expect(roleLabel("cashier")).toBe("Caissier");
    expect(roleLabel("system")).toBe("Automatique");
    expect(roleLabel("discipline_director")).toBe("Directeur de discipline");
    expect(roleLabel(undefined, "rôle historique inconnu")).toBe("rôle historique inconnu");
    expect(roleLabel("code_inconnu", "rôle historique inconnu")).toBe("rôle historique inconnu");
  });

  it("heure sans les secondes : « 29/11/2026 à 14 h 09 »", () => {
    // Espaces insécables dans « à 14 h 09 » : l'heure n'est jamais coupée sur deux lignes (écran et PDF).
    expect(formatDateAtHour(new Date(2026, 10, 29, 14, 9, 37))).toBe(`29/11/2026 à${NBSP}14${NBSP}h${NBSP}09`);
    expect(formatDateAtHour(new Date(2026, 8, 1, 0, 0, 12))).toBe(`01/09/2026 à${NBSP}00${NBSP}h${NBSP}00`);
    expect(formatDateAtHour(new Date(2026, 10, 29, 14, 9)).replace(new RegExp(NBSP, "g"), " ")).toBe("29/11/2026 à 14 h 09");
    expect(formatDateAtHour("pas une date")).toBe("Date inconnue");
    expect(formatDateAtHour(undefined)).toBe("Date inconnue");
  });

  it("écran et PDF : plus de code anglais, de code de rôle, de numéro support_… ni de secondes", () => {
    const source = readFileSync("src/modules/menu/SocialSupportDrawer.tsx", "utf8");
    expect(source).not.toContain("Consulter les nouvelles valeurs");
    expect(source).toContain("Voir le détail");
    expect(source).not.toContain("{decision.id}");
    expect(source).not.toContain('toLocaleString("fr")');
    expect(source).not.toContain("{event.action}");
    expect(source).not.toContain("r.event.action }");
    expect(source).not.toContain('event.actorRole ?? "rôle historique inconnu"');
    expect(source).toContain('supportHistoryActionLabel(r.event.action)');
    expect(source).toContain("formatDateAtHour(r.event.at)");
  });

  it("« Voir le détail » et « Anciennes valeurs » ne se touchent pas : rangée avec un espace entre les boutons", () => {
    const source = readFileSync("src/modules/menu/SocialSupportDrawer.tsx", "utf8");
    const row = source.slice(source.indexOf('data-testid="support-history-actions"') - 60, source.indexOf("Anciennes valeurs"));
    expect(row).toContain('className="mt-2 flex flex-wrap gap-2"');
    expect(row).toContain("Voir le détail");
  });

  it("point 5 : la première liste dit « Par classe », « Par frais »… ; la seconde garde « Toutes les classes »", () => {
    const source = readFileSync("src/modules/menu/SocialSupportDrawer.tsx", "utf8");
    for (const label of ["Par année scolaire", "Par classe", "Par frais", "Par motif", "Par statut", "Par établissement", "Par opération"]) {
      expect(source).toContain(`>${label}</option>`);
    }
    expect(source).toContain('<option value="">Toutes les classes</option>');
  });
});

describe("vraie fonction de la Direction des études", () => {
  const naomie = { role: "study_director", studyFunction: "nursery_director" };
  it("écrit la fonction enregistrée ; sans fonction enregistrée, « Directeur des études » comme avant", () => {
    expect(personFunctionLabel(naomie)).toBe("Directrice maternelle");
    expect(personFunctionLabel({ role: "study_director", studyFunction: "primary_director" })).toBe("Directeur primaire");
    expect(personFunctionLabel({ role: "study_director", studyFunction: "prefect_of_studies" })).toBe("Préfet d'études");
    expect(personFunctionLabel({ role: "study_director", studyFunction: "director_of_studies" })).toBe("Directeur des études");
    expect(personFunctionLabel({ role: "study_director" })).toBe("Directeur des études");
    expect(studyFunctionLabel({ role: "study_director", studyFunction: "n_importe_quoi" })).toBe("Directeur des études");
    expect(personFunctionLabel({ role: "discipline_director" })).toBe("Directeur de discipline");
    expect(personFunctionLabel({ role: "teacher" })).toBe("Enseignant");
  });

  it("Cas sociaux : liste « Sélectionner un personnel » et responsable", () => {
    expect(supportPersonFonction({ id: "n", name: "Naomie KAPINGA NTUMBA", ...naomie })).toBe("Directrice maternelle");
    expect(supportPersonFonction({ id: "s", kind: "service", jobTitle: "Sentinelle" })).toBe("Sentinelle");
    const drawer = readFileSync("src/modules/menu/SocialSupportDrawer.tsx", "utf8");
    expect(drawer).toContain('{p.kind === "service" ? p.jobTitle : personFunctionLabel(p)}');
  });

  it("messages : expéditeur et destinataires avec la vraie fonction", () => {
    const sender = { id: "n", name: "Naomie KAPINGA NTUMBA", ...naomie } as unknown as AppUser;
    const message = { senderId: "n", senderRole: "study_director", senderName: "Naomie KAPINGA NTUMBA" } as unknown as Message;
    expect(administrativeSenderDetails(message, sender).role).toBe("Directrice maternelle");
    expect(administrativeSenderDetails(message).role).toBe("Direction des études");
    expect(administrativeSenderDetails({ senderRole: "discipline_director", senderName: "Paul" } as unknown as Message).role).toBe("Directeur de discipline");
    expect(sentMessageRecipientLabel({ recipientIds: ["n"] } as unknown as Message, [sender])).toBe("Naomie KAPINGA NTUMBA (Directrice maternelle)");
    expect(administrativeRecipientLabel({ role: "study_director", studyFunction: "primary_director" })).toBe("Directeur primaire");
    expect(administrativeRecipientLabel({ role: "cashier" })).toBe("Caissier");
  });

  it("Salaire / Prime : plus de code brut « study_director » ; ancien paiement sans fonction connue = « Direction des études »", () => {
    expect(payrollJobTitleText("study_director", true)).toBe("Direction des études");
    expect(payrollJobTitleText("study_director", true, "nursery_director")).toBe("Directrice maternelle");
    expect(payrollJobTitleText("study_director", true, "")).toBe("Directeur des études");
    expect(payrollJobTitleText("discipline_director", true)).toBe("Directeur de discipline");
    expect(payrollJobTitleText("teacher", true)).toBe("Enseignant");
    expect(payrollJobTitleText("school_admin", true)).toBe("Administrateur scolaire");
    expect(payrollJobTitleText("Sentinelle", false)).toBe("Sentinelle");
    const pdf = readFileSync("src/utils/personnelPayrollPdf.ts", "utf8");
    expect(pdf).not.toContain("value: payment.beneficiaryJobTitle }");
  });

  it("Répartition des frais : partage avec la vraie fonction", () => {
    expect(staffPersonLabel({ role: "study_director", studyFunction: "prefect_of_studies" })).toBe("Préfet d'études");
    expect(staffPersonLabel({ role: "discipline_director" })).toBe("Directeur de discipline");
  });
});

describe("« Directeur de discipline » avec un d minuscule partout", () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sourceFiles(path);
      return /\.(ts|tsx|js)$/.test(name) && !/\.(test|spec)\./.test(name) ? [path] : [];
    });
  }
  // Test lourd : 60 s au lieu de 5 s, il échouait seulement par lenteur quand le PC est chargé (accord de Pacifique, 2/12/2026).
  it("aucun fichier de l'application ni du serveur n'écrit « Directeur de Discipline »", () => {
    const offenders = [...sourceFiles("src"), ...sourceFiles("api")].filter((path) => /Directeurs? de Discipline/.test(readFileSync(path, "utf8")));
    expect(offenders).toEqual([]);
  }, 60_000);
});
