import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PDF_VECTOR_TEXT_ENABLED,
  applyCssTextTransform,
  isWinAnsiText,
  linearGradientLine,
  normalizePdfVectorText,
  parseCssColor,
  parseLinearGradient,
  pdfVectorFamily,
  pdfVectorTextActive,
  replaceUnknown,
  setPdfVectorTextOverride,
  textBelongsToSlice,
} from "./pdfVectorText";

describe("PDF en vrai texte : lecture des styles", () => {
  it("lit les couleurs calculées par le navigateur, transparentes comprises", () => {
    expect(parseCssColor("rgb(20, 33, 61)")).toEqual([20, 33, 61, 1]);
    expect(parseCssColor("rgba(255, 255, 255, 0.55)")).toEqual([255, 255, 255, 0.55]);
    expect(parseCssColor("rgb(20 33 61 / 50%)")).toEqual([20, 33, 61, 0.5]);
    expect(parseCssColor("#2a9d8f")).toEqual([42, 157, 143, 1]);
    expect(parseCssColor("rgba(0, 0, 0, 0)")).toBeNull();
    expect(parseCssColor("transparent")).toBeNull();
  });

  it("écrit les majuscules comme l'écran (text-transform), accents compris", () => {
    expect(applyCssTextTransform("Année scolaire", "uppercase")).toBe("ANNÉE SCOLAIRE");
    expect(applyCssTextTransform("élève modèle", "capitalize")).toBe("Élève Modèle");
    expect(applyCssTextTransform("Reçu", "none")).toBe("Reçu");
  });

  it("choisit Helvetica ou Times selon la police de l'école", () => {
    expect(pdfVectorFamily('Aptos, Calibri, Arial, sans-serif')).toBe("sans");
    expect(pdfVectorFamily('"Times New Roman", Times, serif')).toBe("serif");
    expect(pdfVectorFamily('Georgia, Cambria, "Times New Roman", serif')).toBe("serif");
    expect(pdfVectorFamily('"Trebuchet MS", Arial, sans-serif')).toBe("sans");
  });
});

describe("PDF en vrai texte : signes et accents", () => {
  it("garde les accents français dans les polices du lecteur PDF", () => {
    expect(isWinAnsiText("Élève Françoise, Noël, Zoé — « Très bien » … 12,50 €")).toBe(true);
    expect(isWinAnsiText("Œuvre cœur ’ – •")).toBe(true);
  });

  it("repère les signes absents de ces polices (police Liberation Sans embarquée)", () => {
    expect(isWinAnsiText("1ère A → 2ème A")).toBe(false);
    expect(isWinAnsiText("−5")).toBe(false);
    expect(isWinAnsiText("Arriérés ≥ 10")).toBe(false);
  });

  it("hors ligne (police spéciale indisponible) : équivalent simple, jamais un signe illisible", () => {
    expect(replaceUnknown("1ère A → 2ème A ; −5 ; ≥ 10 ; 😀")).toBe("1ère A -> 2ème A ; -5 ; >= 10 ; ?");
  });

  it("remplace les espaces fines des nombres par une espace insécable, sans changer les chiffres", () => {
    expect(normalizePdfVectorText("1\u202f250,00\u00a0$")).toBe("1\u00a0250,00\u00a0$");
    expect(normalizePdfVectorText("12\u2009000 FC")).toBe("12\u00a0000 FC");
    expect(normalizePdfVectorText("E\u0301cole")).toBe("École");
    expect(normalizePdfVectorText("mot\u200bcollé")).toBe("motcollé");
  });
});

describe("PDF en vrai texte : dégradé de l'heure réservée (horaire)", () => {
  it("lit l'angle et les arrêts de couleur", () => {
    const gradient = parseLinearGradient("linear-gradient(135deg, rgb(253, 230, 138) 25%, rgb(254, 243, 199) 25%, rgb(254, 243, 199) 50%, rgb(253, 230, 138) 50%)");
    expect(gradient?.angle).toBe(135);
    expect(gradient?.stops).toEqual([
      { color: "rgb(253, 230, 138)", position: 0.25 },
      { color: "rgb(254, 243, 199)", position: 0.25 },
      { color: "rgb(254, 243, 199)", position: 0.5 },
      { color: "rgb(253, 230, 138)", position: 0.5 },
    ]);
    expect(parseLinearGradient("none")).toBeNull();
  });

  it("place la ligne du dégradé comme le navigateur", () => {
    const vertical = linearGradientLine(180, 10, 20);
    expect(vertical.x0).toBeCloseTo(5);
    expect(vertical.y0).toBeCloseTo(0);
    expect(vertical.y1).toBeCloseTo(20);
    const diagonal = linearGradientLine(135, 16, 16);
    expect(diagonal.x0).toBeCloseTo(0);
    expect(diagonal.y0).toBeCloseTo(0);
    expect(diagonal.x1).toBeCloseTo(16);
    expect(diagonal.y1).toBeCloseTo(16);
  });
});

describe("PDF en vrai texte : découpe en pages", () => {
  it("écrit chaque ligne sur une seule page, celle qui contient son milieu", () => {
    const slice = { top: 100, bottom: 200 };
    expect(textBelongsToSlice({ y: 190, h: 14 }, slice)).toBe(true);
    expect(textBelongsToSlice({ y: 195, h: 14 }, slice)).toBe(false);
    expect(textBelongsToSlice({ y: 95, h: 14 }, slice)).toBe(true);
    expect(textBelongsToSlice({ y: 90, h: 14 }, slice)).toBe(false);
  });
});

describe("PDF en vrai texte : bascule et périmètre", () => {
  it("une seule bascule générale ; un essai peut forcer l'ancien ou le nouveau moteur", () => {
    expect(PDF_VECTOR_TEXT_ENABLED).toBe(true);
    expect(pdfVectorTextActive(true)).toBe(true);
    expect(pdfVectorTextActive(false)).toBe(false);
    setPdfVectorTextOverride(false);
    expect(pdfVectorTextActive(true)).toBe(false);
    setPdfVectorTextOverride(true);
    expect(pdfVectorTextActive(false)).toBe(true);
    setPdfVectorTextOverride(null);
  });

  // Les PDF qui contiennent des montants restent en image tant que Pacifique n'a pas validé les chiffres avant / après.
  it("PDF d'argent : seuls les 19 essayés au centime avec le vrai code (oui de Pacifique) sont en vrai texte", () => {
    const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
    const count = (source: string) => (source.match(/vectorText:\s*true/g) ?? []).length;
    const calls = (source: string) => source.split("renderAcadPdfPreview({").length - 1;
    // Les 8 (1.88.0) : reçu, dépense, remboursement (pdf.ts), bulletin de paie et avance (même fonction), rapport financier,
    // tableau de bord de l'école, tableau de bord de la coordination.
    // Les 11 (oui de Pacifique du 22/12/2026, essayés au centime : 421 montants au vrai écran, 32/32 identiques ;
    // Paiements / Dépenses de la Coordination essayés au PC avec le vrai code, 10/10 et 6/6) :
    // contrôle des paiements, rapport d'arriérés, historique individuel (ControlModule) ; historique du contrôle,
    // historique salaire / prime, rapport d'arriérés, contrôle (CoordinationControl) ; Paiements / Dépenses (coordinationFinancialExports) ;
    // fiche financière (CoordinationStudentRecord) ; cas sociaux, liste et historique (SocialSupportDrawer) ;
    // Menu Coordination, types de frais et rapport financier (CoordinationMenu).
    const switched: Record<string, number> = {
      "utils/pdf.ts": 3, "utils/personnelPayrollPdf.ts": 1, "utils/reportPdf.ts": 1, "utils/dashboardPdf.ts": 1, "modules/coordination/coordinationDashboardPdf.ts": 1,
      "modules/control/ControlModule.tsx": 3, "modules/coordination/CoordinationControl.tsx": 4, "modules/coordination/coordinationFinancialExports.ts": 1,
      "modules/coordination/CoordinationStudentRecord.tsx": 1, "modules/menu/SocialSupportDrawer.tsx": 1, "modules/coordination/CoordinationMenu.tsx": 1,
    };
    for (const [file, expected] of Object.entries(switched)) expect(count(read(file)), file).toBe(expected);
    for (const file of Object.keys(switched).filter((name) => name.startsWith("modules/"))) expect(calls(read(file)), file).toBe(switched[file]);
    const pdf = read("utils/pdf.ts");
    for (const name of ["generateReceiptPdf", "generateExpensePdf", "generateRefundPdf"]) {
      const body = pdf.slice(pdf.indexOf(`export async function ${name}(`));
      expect(body.slice(0, body.indexOf("\nexport ", 10)), name).toMatch(/renderAcadPdfPreview\(\{ vectorText: true,/);
    }
    // La répartition des frais reste en image : elle n'a pas pu être essayée au vrai écran (oui de Pacifique, condition 3).
    expect(read("modules/menu/FeeAllocationDrawer.tsx")).not.toMatch(/vectorText:\s*true/);
    expect(read("modules/coordination/CoordinationMenu.tsx")).toContain("renderAcadPdfPreview({ vectorText: true,");
  });

  it("tous les autres PDF (sans montant) sont en vrai texte", () => {
    const files: string[] = [];
    const walk = (dir: string) => readdirSync(dir).forEach((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) files.push(path);
    });
    walk(join(__dirname, ".."));
    const nonMoney = [
      "DisciplineAttendanceDrawer.tsx", "YearPassageConsultation.tsx", "advisorStudentsPdf.ts", "visitDisplay.ts", "StaffAttendanceSheet.tsx",
      "CoordinationStudents.tsx", "DisciplinePortal.tsx", "outgoingCorrespondencePdf.ts", "SecretaryCorrespondenceModule.tsx", "secretaryListPdf.ts",
      "SecretaryMedicalTools.tsx", "SecretaryReportsModule.tsx", "publishedTimetableView.ts", "studySchedulePdf.ts", "consolidatedGradesPdf.ts",
      "teacherGradingPdf.ts", "parentsDirectoryPdf.ts", "personnelPdf.ts", "studentPdf.ts",
    ];
    for (const name of nonMoney) {
      const file = files.find((path) => path.endsWith(name));
      expect(file, name).toBeTruthy();
      const source = readFileSync(file as string, "utf8");
      const calls = source.split("renderAcadPdfPreview({").length - 1;
      const vector = source.split("renderAcadPdfPreview({ vectorText: true,").length - 1;
      expect(vector, name).toBe(calls);
    }
  });

  it("aucune colonne de tableau PDF n'échappe deux fois (N'Kulu, pas N&#039;Kulu)", () => {
    // pdfTable échappe déjà chaque cellule : une colonne qui appelle escapePdfHtml l'échapperait deux fois.
    const offenders: string[] = [];
    const walk = (dir: string) => readdirSync(dir).forEach((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && /render: [^\n]*escapePdfHtml\(/.test(readFileSync(path, "utf8"))) offenders.push(name);
    });
    walk(join(__dirname, ".."));
    expect(offenders).toEqual([]);
  });

  it("le pied de page remet l'étirement à 100 % (sinon « G é n é r é »)", () => {
    const pdf = readFileSync(join(__dirname, "pdf.ts"), "utf8");
    expect(pdf).toMatch(/footerText = [^\n]*horizontalScale: 1/);
    const engine = readFileSync(join(__dirname, "pdfVectorText.ts"), "utf8");
    expect(engine).not.toMatch(/\? \{ baseline: "alphabetic", horizontalScale \} : \{ baseline: "alphabetic" \}/);
  });
});
