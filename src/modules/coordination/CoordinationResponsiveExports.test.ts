import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const students = readFileSync(new URL("./CoordinationStudents.tsx", import.meta.url), "utf8");
const control = readFileSync(new URL("./CoordinationControl.tsx", import.meta.url), "utf8");
const menu = readFileSync(new URL("./CoordinationMenu.tsx", import.meta.url), "utf8");
const subCoordinations = readFileSync(new URL("./SubCoordinationManagement.tsx", import.meta.url), "utf8");
const drawer = readFileSync(new URL("../../components/ui/AdminDrawer.tsx", import.meta.url), "utf8");

describe("responsive et exports Coordination", () => {
  it("retire les téléchargements financiers globaux et conserve le bouton PDF dans Élèves et Contrôle", () => {
    for (const source of [students, control]) {
      expect(source).not.toContain("Télécharger les paiements PDF");
      expect(source).not.toContain("Télécharger les dépenses PDF");
      expect(source).not.toContain("exportCoordinationFinancialTransactions");
      expect(source).toMatch(/<PdfButton [^\n]*busy=\{(?:exporting|pdfExporting)\} \/>/); // 18/12/2026 : chargement officiel dans le bouton PDF
      expect(source).not.toContain("createPaymentTransaction");
      expect(source).not.toContain("createExpenseTransaction");
    }
  });

  it("conserve les PDF individuels et résout l’école source sans fallback Coordination", () => {
    expect(control).toContain("resolveFinancialOperationSchool(operation, schoolsById)");
    expect(control).toContain("generateReceiptPdf(payment, student, feeType, school");
    expect(control).toContain("generateExpensePdf(expense, school, year");
    expect(control).toContain("MISSING_FINANCIAL_OPERATION_SCHOOL_ERROR");
    expect(control).toContain('headers={["Élève", "École", "Montant", "Date", "PDF"]}');
    expect(control).toContain('headers={["École", "Catégorie", "Description", "Montant", "Date", "PDF"]}');
  });

  it("empile les commandes mobiles et met les commandes sur une ligne dès l'ordinateur (1024 px)", () => {
    expect(students).toContain("grid-cols-1 items-stretch gap-2 sm:grid-cols-2 lg:grid-cols-");
    expect(control).toContain("grid-cols-1 items-stretch gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))");
    expect(control).not.toContain("lg:flex lg:flex-nowrap");
  });

  it("aligne École et Année à parts égales sans toucher à la résolution métier, puis une seule ligne desktop", () => {
    expect(control).toContain('grid-cols-2 gap-2 rounded border border-blue-100');
    expect(control.indexOf('aria-label="Filtrer par école"')).toBeLessThan(control.indexOf('aria-label="Année scolaire"'));
    expect(control).toContain('coordinationYearChoices(page.years, schools.filter');
    expect(control).toContain('xl:grid-cols-[repeat(3,minmax(5rem,1fr))');
    expect(control).not.toContain('aria-label="Rechercher un élève dans le contrôle"');
    expect(control.indexOf('aria-label="Année scolaire"')).toBeLessThan(control.indexOf('<SectionTitle title="Contrôle"'));
  });

  it("utilise la variante large pour les tableaux sans élargir les formulaires simples", () => {
    expect(drawer).toContain('width?: "default" | "wide"');
    expect(menu).toContain('width={drawer === "settings" ? "default" : "wide"}');
    expect(menu).toContain('<AdminDrawer width="wide" title={`Personnel');
    expect(control).toContain('<AdminDrawer width="wide" title="Historique du contrôle"');
    expect(subCoordinations).toContain('<AdminDrawer title="Créer sous-coordination"');
  });

  it("garde les tableaux dans leur propre zone de défilement et les formulaires mobiles sur une colonne", () => {
    expect(menu).toContain('className="max-w-full overflow-x-auto"');
    expect(control).toContain("<StickyScrollGroup><StickyScrollTable><table");
    expect(menu).toContain('className="grid min-w-0 gap-2 sm:grid-cols-2"');
    expect(subCoordinations).toContain('className="grid grid-cols-1 gap-2 sm:grid-cols-2"');
    expect(subCoordinations).toContain("min-w-0 break-words");
  });

  it("fixe les barres d'actions hors du contenu verticalement scrollable", () => {
    expect(drawer).toContain("toolbar?: ReactNode");
    expect(drawer).toContain("footer?: ReactNode");
    expect(drawer).toContain("shrink-0 border-b");
    expect(drawer).toContain("shrink-0 border-t");
    expect(menu).toContain("toolbar={drawerToolbar()}");
    expect(menu).toContain("footer={drawerFooter()}");
    expect(control).toMatch(/data-control-history-filters[\s\S]*?<select aria-label="Type d'historique"[\s\S]*?Paiements<\/option>[\s\S]*?Dépenses<\/option>[\s\S]*?Autres entrées<\/option>[\s\S]*?Salaire \/ Prime<\/option>/);
    expect(subCoordinations).toContain("sticky top-0 z-10");
  });

  it("aligne l'année de référence avec l'export et retire les deux dates annuelles", () => {
    expect(menu).toContain("Année de référence");
    expect(menu).toContain("schoolYearDatesFromName(yearName)");
    expect(menu).not.toContain('aria-label="Date de début de l’année"');
    expect(menu).not.toContain('aria-label="Date de fin de l’année"');
  });

  it("initialise les deux bornes financières aujourd'hui et bloque le futur", () => {
    expect(menu).toContain("useState(localDate)");
    expect(menu.match(/max=\{localDate\(\)\}/g)).toHaveLength(2);
    expect(menu).toContain("financialDateRangeError");
    expect(menu).not.toContain('if (nextError.includes("future")) return;');
    expect(menu).toContain('if (boundary === "from") setFrom(value); else setTo(value);');
    expect(menu).toContain("if (dateError) return;");
  });

  it("retire la phrase Super Administrateur des paramètres et filtre ses audits de la vue Coordination", () => {
    expect(menu).not.toContain("Le rattachement des écoles reste réservé au Super Administrateur.");
    expect(menu).toContain("!isSuperAdministratorAuditLog(item)");
  });
});
