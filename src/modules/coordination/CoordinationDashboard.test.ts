import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const dashboard = readFileSync(new URL("./CoordinationDashboard.tsx", import.meta.url), "utf8");
const adminDashboard = readFileSync(new URL("../dashboard/Dashboard.tsx", import.meta.url), "utf8");
const portal = readFileSync(new URL("./CoordinationPortal.tsx", import.meta.url), "utf8");
const readModel = readFileSync(new URL("../../services/coordinationReadModel.ts", import.meta.url), "utf8");
const pdf = readFileSync(new URL("./coordinationDashboardPdf.ts", import.meta.url), "utf8");

describe("alignement du Dashboard Coordination", () => {
  it("reprend les six cartes Administrateur dans l'ordre exact, sans les cartes financières retirées", () => {
    // 16/12/2026 (décision de Pacifique) : « Élèves actifs », aucun calcul changé.
    // 17/12/2026 (décision de Pacifique) : « Parents actifs » (texte partagé ACTIVE_PARENTS_LABEL, sans petite ligne depuis le 25/12/2026).
    const labels = ["Élèves actifs", "Nombre de classes", "ACTIVE_PARENTS_LABEL", "Administrateurs", "Caissiers", "Directeurs de discipline"];
    for (const source of [dashboard, adminDashboard]) {
      let cursor = -1;
      labels.forEach((label) => {
        // Le Dashboard Administrateur écrit parfois les accents en \u00e9 : les deux écritures sont acceptées.
        const escaped = label.replace(/[^\x20-\x7e]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
        const next = label === "ACTIVE_PARENTS_LABEL"
          ? source.indexOf("label: ACTIVE_PARENTS_LABEL")
          : [label, escaped].map((text) => source.indexOf(`label: "${text}"`)).find((index) => index >= 0) ?? -1;
        expect(next).toBeGreaterThan(cursor);
        cursor = next;
      });
    }
    for (const source of [dashboard, adminDashboard, pdf]) expect(source).not.toContain("Parents avec un enfant actif");
    // Décision du 30/11/2026 : ces 6 cartes ne sont plus sur aucun Dashboard (les 5 premiers chiffres restent dans « KPI financier »).
    for (const label of ["Montant officiel", "Réductions et exonérations", "Montant net exigible", "Frais encaissés", "Montant restant", "Arriérés"]) {
      expect(dashboard).not.toContain(`{ label: "${label}`);
      expect(adminDashboard).not.toContain(`{ label: "${label}`);
    }
  });

  it("réutilise les graphiques et helpers du Dashboard Administrateur", () => {
    expect(dashboard).toContain("FinancialFeeShareChart");
    expect(dashboard).toContain("TransactionComboChart");
    expect(dashboard).toContain("buildDashboardTransactionDayRows");
    expect(dashboard).toContain("buildCoordinationDashboardStats");
    expect(dashboard).toContain("formatCurrencyMoney");
  });

  it("formate les compteurs des cartes et tableaux sans toucher aux montants stockés", () => {
    expect(readFileSync("src/components/ui/SphereGrid.tsx", "utf8")).toContain('typeof value === "number" ? formatCount(value) : value');
    expect(dashboard).toContain("formatCount(row.total)");
    expect(dashboard).toContain("formatCount(stats.totalStudents)");
    expect(adminDashboard).toContain("formatCount(row.total)");
    expect(adminDashboard).toContain("formatCount(totalStudents)");
  });

  it("conserve dans les deux vues les mêmes blocs et la grille responsive des cartes", () => {
    for (const label of ["Indicateurs financiers", "Transactions du jour"]) {
      expect(adminDashboard).toContain(label);
      expect(dashboard).toContain(label);
    }
    expect(adminDashboard).toContain("Entrées et sorties");
    expect(dashboard).toContain("<TransactionComboChart");
    expect(adminDashboard).toContain("buildDashboardClassRows(filteredStudents)");
    expect(dashboard).toContain("stats.classRows.map");
    expect(adminDashboard).toContain("<SphereGrid items={cards} memory=");
    expect(dashboard).toContain("<SphereGrid items={firstLoad ? cards.map((card) => ({ ...card, value: undefined })) : cards} memory=");
    expect(dashboard).toContain('className="mt-3 overflow-x-auto"');
  });

  it("expose tous les blocs, périodes, reset et filtre école attendus", () => {
    for (const label of ["Indicateurs financiers", "Recouvrement selon les filtres sélectionnés.", "Transactions du jour", "Élèves par classe", "Réinitialiser", "<PdfButton", "Toutes les écoles", "Toutes mes écoles"]) expect(dashboard).toContain(label);
    expect(dashboard).toContain("transactionPeriod");
    expect(dashboard).toContain("onSchoolChange(\"\")");
    expect(portal).toContain("<CoordinationDashboard");
  });

  it("place le titre et sa description avant la barre responsive complète", () => {
    const heading = dashboard.indexOf('data-testid="coordination-dashboard-heading"');
    const title = dashboard.indexOf(">Accueil</h1>", heading);
    const description = dashboard.indexOf("Statistiques limitées aux années actives alignées", title);
    const actions = dashboard.indexOf('data-testid="coordination-dashboard-actions"');
    expect(heading).toBeGreaterThan(-1);
    expect(title).toBeGreaterThan(heading);
    expect(description).toBeGreaterThan(title);
    expect(actions).toBeGreaterThan(description);
    expect(dashboard).not.toContain("lg:flex-row lg:items-end lg:justify-between");
    expect(dashboard).toContain("grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-");
    for (const control of ["Filtrer par école", "Filtrer par section", "Date de début", "Date de fin", "Réinitialiser", "<PdfButton"]) {
      expect(dashboard).toContain(control);
    }
  });

  it("charge un seul modèle paginé par lots, sans listener par carte", () => {
    expect(dashboard).not.toContain("loadCoordinationDashboardReadModel");
    expect(portal.match(/loadCoordinationDashboardReadModel/g)).toHaveLength(2);
    expect(readModel).toContain("mapCoordinationSchoolBatches(schoolIds, isDelegate");
    expect(readModel).toContain("limit(500)");
    expect(readModel).toContain("startAfter(cursor)");
    expect(readModel).toContain('loadBySchools<Student>("students"');
    expect(dashboard).not.toContain("onSnapshot");
  });

  it("ne confond pas chargement, erreur et exclusion d'une école réellement non alignée", () => {
    expect(portal).toContain("loadedSupervisionScope !== supervisionScope");
    expect(dashboard).toContain("const exclusionsKnown = !firstLoad && !loadError && !loading;");
    expect(dashboard).toContain("displayVerified && hasUnknownFinancialCurrency");
    expect(dashboard).toContain("disabled={!scopedSchools.length || pdfExportBlocked}");
    // 30/11/2026 : le PDF n'attend plus le calcul des arriérés (carte retirée).
    // 17/12/2026 (lot A) : le PDF attend aussi le nombre « Parents actifs » calculé par le serveur (jamais un chiffre faux).
    expect(dashboard).toContain('pdfExportBlocked = financialExportBlocked || noCountedSchool || typeof activeParentsTotal !== "number";');
    expect(adminDashboard).toContain("expenseResolution.status === \"loading\"");
    expect(adminDashboard).toContain("financialVerificationReady && hasUnreliableFinancialCurrency");
  });

  it("exporte la vue avec identité Coordination et contexte école", () => {
    expect(pdf).toContain("coordinationPdfInstitution(coordination, contextSchool)");
    // 30/11/2026 (accord de l'utilisateur) : même choix d'écoles et mêmes noms de blocs que l'écran.
    expect(pdf).toContain('selectedSchoolId ? contextSchool.name : `Toutes les écoles (${formatCount(schools.length)})`');
    expect(dashboard).toContain('user.role === "sub_coordination_admin" ? "Toutes mes écoles" : "Toutes les écoles"} (${formatCount(schools.length)})');
    for (const section of ["Indicateurs", "Indicateurs financiers", "dashboardPdfFeeTable", "dashboardPdfFeeShareChart", "Transactions du jour", "Entrées et sorties", "Élèves par classe"]) expect(pdf).toContain(section);
  });

  it("rend les cartes multi-devises sur des lignes distinctes et un graphique par devise", () => {
    // 30/11/2026 : les cartes financières multi-devises sont retirées ; chaque monnaie garde son bloc « KPI financier ».
    expect(dashboard).not.toContain('className="grid gap-1 text-xl"');
    expect(dashboard).toContain("stats.financialGroups.map");
    expect(dashboard).toContain("chartGroups.map");
    expect(dashboard).not.toContain('.join(" · ")');
  });
});

describe("Dashboard Coordination : écoles exclues expliquées, jamais de faux 0", () => {
  const source = readFileSync(new URL("./CoordinationDashboard.tsx", import.meta.url), "utf8");
  it("si aucune école n'est comptée, aucun chiffre n'est affiché, et l'explication dit comment corriger", () => {
    expect(source).toContain("const noCountedSchool = exclusionsKnown && scopedSchools.length > 0 && exclusions.length === scopedSchools.length;");
    expect(source).toContain("{!noCountedSchool && <>");
    expect(source).toContain("Aucun chiffre n'est affiché : aucune école de ce périmètre n'est comptée dans les statistiques.");
    expect(source).toContain("<b>Pour corriger :</b> ouvrez Menu › Année scolaire");
    expect(source).not.toContain("école(s) non alignée(s) sur l’année de référence sont exclues des statistiques.");
  });
});
