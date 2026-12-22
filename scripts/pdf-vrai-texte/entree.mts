// Fichier .mts : lu seulement par esbuild (navigateur), hors de la vérification tsconfig.node (scripts/**/*.ts, sans DOM).
/**
 * Essai « PDF en vrai texte » : fabrique chaque PDF d'Acadéa avec des données fictives, avec l'ancien moteur (image)
 * puis le nouveau (vrai texte). Utilisé seulement par `essai.mjs` (navigateur Chromium local), jamais par l'application.
 */
import { setPdfVectorTextOverride } from "../../src/utils/pdfVectorText";
import { escapePdfHtml, generateExpensePdf, generateReceiptPdf, generateRefundPdf, pdfInfoGrid, pdfSection, pdfTable, renderAcadPdfPreview } from "../../src/utils/pdf";
import { exportAgeHomogeneityPdf, exportStudentsPdf } from "../../src/utils/studentPdf";
import { printPersonnelListPdf, printPersonnelProfilePdf } from "../../src/utils/personnelPdf";
import { printParentsDirectoryPdf } from "../../src/utils/parentsDirectoryPdf";
import { exportPublishedTimetablePdf } from "../../src/modules/studies/publishedTimetableView";
import { exportFilteredStudySchedulePdf } from "../../src/modules/studies/studySchedulePdf";
import { exportCorrespondenceListPdf, exportSecretaryReportListPdf } from "../../src/modules/secretary/secretaryListPdf";
import { previewOutgoingCorrespondence } from "../../src/modules/secretary/outgoingCorrespondencePdf";
import { exportAdvisorStudentsPdf } from "../../src/modules/advisors/advisorStudentsPdf";
import { downloadClassVisitPdf, downloadOrientationNotePdf } from "../../src/modules/advisors/visitDisplay";
import { exportTeacherGradesPdf } from "../../src/modules/teacher/teacherGradingPdf";
import { exportConsolidatedGradesPdf } from "../../src/modules/teacher/consolidatedGradesPdf";
import { printPersonnelPaymentPdf } from "../../src/utils/personnelPayrollPdf";
import { exportReportPdf } from "../../src/utils/reportPdf";
import { exportDashboardReportPdf } from "../../src/utils/dashboardPdf";
import { medicalRecordPdfSections } from "../../src/modules/secretary/medicalRecordPdf";
import { reportSignatoriesPdfHtml } from "../../src/modules/secretary/reportSignatories";
import { exportCoordinationDashboardPdf } from "../../src/modules/coordination/coordinationDashboardPdf";
import { totalsByRecordedCurrency } from "../../src/utils/operationCurrency";
import { exportCoordinationFinancialTransactions } from "../../src/modules/coordination/coordinationFinancialExports";
import { controlArrearsPdfSections } from "../../src/utils/controlArrearsPdf";
import { historicalArrearsPdfSection } from "../../src/modules/control/historicalArrearsPdf";
import { personnelPayrollHistoryPdfSections } from "../../src/utils/personnelPayrollHistoryExport";
import { formatCurrencyMoney } from "../../src/utils/currency";

type Case = { name: string; label: string; money: boolean; run: () => Promise<unknown> };

const school = {
  id: "ecole-fictive", name: "Complexe Scolaire Évangélique « Lumière » de Kinshasa", acronym: "CSEL",
  address: "Avenue de l'Église n° 12, Gombe", phone: "+243 99 000 00 00", email: "contact@ecole-fictive.test",
  motto: "Discipline – Travail – Réussite", activeSchoolYearId: "annee-fictive", status: "active",
  subscriptionPlan: "Starter", subscriptionAmount: 0,
} as never;
const year = { id: "annee-fictive", schoolId: "ecole-fictive", name: "2026-2027", startsAt: "2026-09-01", endsAt: "2027-07-02", status: "active", currency: "USD" } as never;

const firstNames = ["Émilie", "Gérard", "Françoise", "Noël", "Zoé", "Ange-Désiré", "Hélène", "Jérôme", "Béatrice", "Cédric"];
const lastNames = ["Kabeya", "Mbuyi", "Ngoy", "Tshibangu", "Lukusa", "Mukendi", "Kalala", "Ilunga", "Mwamba", "Kasongo"];
const students = Array.from({ length: 64 }, (_, index) => ({
  id: `eleve-${index}`, schoolId: "ecole-fictive", schoolYearId: "annee-fictive", matricule: `ACD-27-${String(100 + index).padStart(4, "0")}`,
  nom: lastNames[index % 10], postnom: lastNames[(index + 3) % 10], prenom: firstNames[index % 10], sexe: index % 2 ? "M" : "F",
  birthDate: `201${index % 10}-0${(index % 9) + 1}-1${index % 10}`, address: "Quartier Matonge", phone: "0990000000",
  className: ["8ème CTEB A", "4ème Humanité", "7ème CTEB", "3ème Primaire"][index % 4], option: index % 4 === 1 ? "Mécanique" : undefined, status: "active",
})) as never[];

function photoDataUrl() {
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 300;
  const context = canvas.getContext("2d")!;
  const gradient = context.createLinearGradient(0, 0, 240, 300);
  gradient.addColorStop(0, "#9fb7d9");
  gradient.addColorStop(1, "#2a4d7a");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 240, 300);
  context.fillStyle = "#f2d3b3";
  context.beginPath();
  context.arc(120, 120, 60, 0, Math.PI * 2);
  context.fill();
  return canvas.toDataURL("image/jpeg", 0.92);
}

function logoDataUrl() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#2a9d8f";
  context.beginPath();
  context.arc(64, 64, 60, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#ffffff";
  context.font = "bold 54px Arial";
  context.textAlign = "center";
  context.fillText("L", 64, 84);
  return canvas.toDataURL("image/png");
}

const payment = {
  id: "paiement-1", schoolId: "ecole-fictive", schoolYearId: "annee-fictive", studentId: "eleve-1", feeTypeId: "frais-1",
  amount: 1250.5, currency: "USD", paidAt: "2026-12-14", receiptNumber: "REC-2026-00042", cashierName: "Hélène Mukendi",
  note: "Deuxième tranche des frais scolaires – paiement en espèces", feeName: "Frais scolaires",
} as never;

// Cas « apostrophe » : « avant » rejoue l'ancien double échappement des colonnes, « après » la correction 1.87.0.
let essaiApres = false;
const apostropheStudents = [{ matricule: "AC-101", nom: "N'Kulu", postnom: "Mbaya", prenom: "Grâce", school: "Lycée « Lumière »", className: "7ème CTEB" }, { matricule: "AC-102", nom: "D'Almeida", postnom: "Kasongo", prenom: "Élie", school: "Lycée « Lumière »", className: "8ème CTEB" }];

const cases: Case[] = [
  {
    name: "eleves-coordination-apostrophe", label: "Élèves — Coordination (nom avec apostrophe)", money: false,
    run: () => {
      const cell = (value: string) => essaiApres ? value : escapePdfHtml(value);
      return renderAcadPdfPreview({ vectorText: true, filename: "eleves-coordination.pdf", title: "Élèves — Coordination", school, year, sections: [pdfSection("Élèves", pdfTable([
        { header: "Matricule", render: (student: typeof apostropheStudents[number]) => cell(student.matricule) },
        { header: "Élève", render: (student) => cell(`${student.nom} ${student.postnom} ${student.prenom}`) },
        { header: "École", render: (student) => cell(student.school) },
        { header: "Classe", render: (student) => cell(student.className) },
      ], apostropheStudents, "Aucun élève.", { fitContent: true } as never))] });
    },
  },
  { name: "liste-eleves", label: "Liste des élèves", money: false, run: () => exportStudentsPdf({ ...(school as object), logoUrl: logoDataUrl() } as never, year, students, ["Toutes les classes", "Sexe : tous"]) },
  { name: "homogeneite-age", label: "Homogénéité d'âge", money: false, run: () => exportAgeHomogeneityPdf(school, year, students) },
  {
    name: "fiche-personnel", label: "Fiche individuelle du personnel", money: false,
    run: () => printPersonnelProfilePdf(school, { id: "p1", name: "Kabeya Ilunga Béatrice", email: "beatrice@ecole-fictive.test", phone: "+243 99 111 22 33", role: "teacher", schoolId: "ecole-fictive", sectionIds: ["CTEB"], createdAt: "2024-02-03T00:00:00.000Z" } as never, {
      id: "p1", personnelId: "p1", schoolId: "ecole-fictive", matricule: "PER-000001", lastName: "Kabeya", middleName: "Ilunga", firstName: "Béatrice",
      jobTitle: "Professeure de français", gender: "F", birthDate: "1990-05-04", birthPlace: "Lubumbashi", address: "Avenue des Écoles, Gombe",
      engagementDate: "2020-09-01", contractType: "CDI", educationLevel: "Licence", diploma: "Licence en pédagogie appliquée", specialty: "Français – Latin",
      trainingInstitution: "ISP Gombe", graduationYear: 2014, emergencyContactName: "Paul Kabeya", emergencyContactRelationship: "Frère", emergencyContactPhone: "+243 99 222 33 44",
      observations: "Très ponctuelle ; sérieuse et appréciée des élèves.\nResponsable du club de lecture « Les Jeunes Plumes ».", photoUrl: photoDataUrl(),
      createdAt: "2026-01-01", createdBy: "admin", updatedAt: "2026-01-01", updatedBy: "admin",
    } as never, new Date("2026-12-22T09:30:00Z")),
  },
  {
    name: "liste-personnel", label: "Liste du personnel", money: false,
    run: () => printPersonnelListPdf(school, Array.from({ length: 18 }, (_, index) => ({ id: `p${index}`, name: `${lastNames[index % 10]} ${firstNames[index % 10]}`, email: `p${index}@ecole-fictive.test`, phone: "0990001122", role: index % 4 ? "teacher" : "cashier", schoolId: "ecole-fictive", createdAt: "2024-02-03T00:00:00.000Z" })) as never, "active", new Date("2026-12-22T09:30:00Z")),
  },
  {
    name: "horaire", label: "Horaire", money: false,
    run: () => renderAcadPdfPreview({
      filename: "horaire-essai.pdf", title: "Horaire", school, year, subtitle: "Classe : 3ème Primaire",
      sections: [pdfSection("Horaire filtré", pdfTable<{ jour: string; heure: string; cours: string; enseignant: string; reserve?: boolean; libre?: boolean }>([
        { header: "Jour", render: (row) => row.jour }, { header: "Heure", render: (row) => row.heure }, { header: "Cours", render: (row) => row.cours }, { header: "Enseignant", render: (row) => row.enseignant },
      ], [
        { jour: "Lundi", heure: "07 h 30 – 08 h 20", cours: "Français", enseignant: "Béatrice Kabeya" },
        { jour: "Lundi", heure: "08 h 20 – 09 h 10", cours: "Réservée (prière)", enseignant: "—", reserve: true },
        { jour: "Mardi", heure: "07 h 30 – 08 h 20", cours: "Heure libre", enseignant: "—", libre: true },
        { jour: "Mercredi", heure: "10 h 00 – 10 h 50", cours: "Éducation civique et morale", enseignant: "Jérôme Ngoy" },
      ], "Aucun cours.", { rowClass: (row) => row.reserve ? "pdf-heure-bloquee" : row.libre ? "pdf-heure-libre" : "" }))],
    }),
  },
  {
    name: "signes-speciaux", label: "Essai : signes spéciaux", money: false,
    run: () => renderAcadPdfPreview({
      filename: "signes.pdf", title: "Signes spéciaux", school, year,
      sections: [pdfSection("Texte", pdfInfoGrid([
        { label: "Flèche", value: "1ère A → 2ème A" }, { label: "Moins", value: "−5 points" }, { label: "Comparaison", value: "Arriérés ≥ 10" },
        { label: "Guillemets", value: "« Très bien » ’ … – —" }, { label: "Œuvre", value: "Œuvre cœur Ÿ €" }, { label: "Point médian", value: "École · Année" },
      ]) + `<p style="margin:8px 0">Texte long qui passe à la ligne : ${"Les élèves de l'École « Lumière » étudient le français, l'histoire et la géographie avec sérieux. ".repeat(6)}</p>`)],
    }),
  },
  { name: "recu-paiement", label: "Reçu de paiement", money: true, run: () => generateReceiptPdf(payment, students[1], { name: "Frais scolaires" }, school, "Hélène Mukendi", "F") },
];


const longText = "Les élèves ont participé activement ; la discipline est bonne. Il faut renforcer la lecture à voix haute et l'expression écrite, surtout en français. L'enseignant prépare ses leçons avec soin et utilise le tableau de façon claire. ";

function correspondence(reference: string, index: number) {
  return {
    id: `courrier-${index}`, referenceNumber: reference, date: "2026-12-1" + (index % 9), recipient: "Inspection provinciale de l'Enseignement", subject: `Demande d'autorisation n° ${index + 1} — sortie pédagogique`,
    type: "outgoing", status: "sent", createdAt: "2026-12-01", createdBy: "secretaire",
    outgoing: {
      issuePlace: "Kinshasa", recipient: { salutation: "mr", functionTitle: "l'Inspecteur provincial", fullName: "Jean-Pierre Mukendi", institution: "Inspection provinciale de l'EPST", address: "Boulevard du 30 Juin", city: "Kinshasa", country: "République démocratique du Congo" },
      specialMention: "", priority: "urgent", confidentiality: "confidential", previousReference: "SEC/2026/011",
      announcedAttachments: [{ title: "Liste des élèves participants", copies: 2, includeInPdf: true }],
      salutation: "Monsieur l'Inspecteur,",
      introduction: "Nous avons l'honneur de solliciter votre autorisation pour une sortie pédagogique au Jardin botanique de Kisantu.",
      mainMessage: longText + longText, details: "La sortie aura lieu le vendredi 15 janvier 2027, de 7 h 30 à 16 h 00, sous la conduite de quatre enseignants.",
      justification: "Cette activité complète le programme de sciences naturelles (2ème Humanité).", expectedFollowUp: "", conclusion: "Dans l'attente de votre réponse favorable, nous vous prions d'agréer l'expression de notre haute considération.",
      closingFormula: "", copies: [{ nameOrFunction: "Préfet des études", institution: "CS Lumière", includeInPdf: true }, { nameOrFunction: "Comité des parents", institution: "", includeInPdf: true }],
      signer: { name: "Sœur Marie-Thérèse Ngoy", functionTitle: "Directrice", signatureSpace: "medium", stampRequired: true },
      signatories: [{ name: "Sœur Marie-Thérèse Ngoy", functionTitle: "Directrice" }],
      visa: { required: false },
    },
    pdfSettings: { fontFamily: "Times New Roman", fontSize: 12, lineSpacing: 1.5, pageSize: "A4" },
  } as never;
}

const consolidatedSlots = ["period_1", "period_2", "semester_1_exam", "period_3", "period_4", "semester_2_exam"];
function consolidatedClass(classIndex: number, studentCount: number) {
  const courses = ["Mathématiques", "Français", "Éducation civique"].map((name, courseIndex) => ({ key: `class-${classIndex}-course-${courseIndex}`, classId: `class-${classIndex}`, subjectId: `subject-${courseIndex}`, name }));
  const rows = Array.from({ length: studentCount }, (_, index) => ({
    student: { id: `student-${classIndex}-${index}`, nom: lastNames[index % 10], postnom: lastNames[(index + 4) % 10], prenom: firstNames[index % 10] },
    scores: Object.fromEntries(courses.map((course) => [course.key, Object.fromEntries(consolidatedSlots.map((slot, slotIndex) => [slot, 8 + ((index + slotIndex) % 12)]))])),
    maxima: Object.fromEntries(courses.map((course) => [course.key, Object.fromEntries(consolidatedSlots.map((slot) => [slot, 20]))])),
    statuses: Object.fromEntries(courses.map((course) => [course.key, {}])),
    evaluations: Object.fromEntries(consolidatedSlots.map((slot) => [slot, { score: null, maximum: null, percentage: null, rank: null, complete: false }])),
  }));
  return { report: { courses, students: rows }, className: `${classIndex + 1}ère Humanité Pédagogie` };
}

function genericList(name: string, label: string, title: string, headers: string[], rows: string[][], options: { orientation?: "portrait" | "landscape"; breaks?: boolean } = {}): Case {
  return {
    name, label, money: false,
    run: () => renderAcadPdfPreview({
      filename: `${name}.pdf`, title, school, year, subtitle: "Filtres : toutes les classes", orientation: options.orientation, studentCount: rows.length,
      sections: (options.breaks ? [rows.slice(0, Math.ceil(rows.length / 2)), rows.slice(Math.ceil(rows.length / 2))] : [rows]).map((part, partIndex) => pdfSection(options.breaks ? `Classe ${partIndex + 1}` : "Liste", pdfInfoGrid([{ label: "Classe", value: `${partIndex + 3}ème Primaire` }, { label: "Période", value: "Semaine du 14 au 18 décembre 2026" }, { label: "Nombre", value: String(part.length) }]) + pdfTable(headers.map((header, column) => ({ header, render: (row: string[]) => row[column], align: column === 0 ? "center" as const : undefined })), part, "Aucune ligne.", { fitContent: true } as never), { pageBreakBefore: partIndex > 0 })),
    }),
  };
}

const days = ["Lundi 14/12", "Mardi 15/12", "Mercredi 16/12", "Jeudi 17/12", "Vendredi 18/12"];
const statusChoices = ["Présent", "Absent", "Retard", "Présent", "Excusé"];

cases.push(
  {
    name: "parents", label: "Liste des parents / tuteurs", money: false,
    run: () => printParentsDirectoryPdf({ school, year, printedAt: new Date("2026-12-22T09:30:00Z"), entries: Array.from({ length: 26 }, (_, index) => ({ parent: { fullName: `${lastNames[index % 10]} ${firstNames[(index + 2) % 10]}`, phone: "+243 99 000 11 22", email: `parent${index}@exemple.test` }, children: [{ displayName: `${lastNames[index % 10]} ${firstNames[index % 10]}`, classLabel: "3ème Primaire" }, ...(index % 3 ? [] : [{ displayName: `${lastNames[index % 10]} Noël`, classLabel: "1ère Humanité" }])] })) as never }),
  },
  { name: "liste-courriers", label: "Liste des courriers", money: false, run: () => exportCorrespondenceListPdf({ rows: Array.from({ length: 14 }, (_, index) => correspondence(`SEC/2026/${String(index + 20).padStart(3, "0")}`, index)), school, year, filters: "Type : sortant | Année : 2026-2027", typeLabel: () => "Courrier sortant" }) },
  { name: "liste-rapports", label: "Liste des rapports", money: false, run: () => exportSecretaryReportListPdf({ rows: Array.from({ length: 9 }, (_, index) => ({ id: `r${index}`, reportNumber: `RAP/2026/${index + 1}`, documentDate: "2026-12-1" + index, type: "meeting_minutes", title: `Réunion du conseil de discipline n° ${index + 1}`, authorName: "Hélène Mukendi", structuredContent: { lieu: "Salle des professeurs" } })) as never, school, year, filters: "Tous les types", typeLabels: { meeting_minutes: "Procès-verbal de réunion" } as never }) },
  { name: "courrier-sortant", label: "Courrier sortant", money: false, run: () => previewOutgoingCorrespondence(correspondence("SEC/2026/042", 1), school, year) },
  {
    name: "rapport-pv", label: "Rapport ou procès-verbal de réunion", money: false,
    run: () => renderAcadPdfPreview({
      filename: "rapport.pdf", title: "Procès-verbal de la réunion des parents", school, year, subtitle: "Procès-verbal de réunion · RAP/2026/007",
      sections: [`<div class="report-info-row">${pdfInfoGrid([{ label: "DATE", value: "Mardi 15 décembre 2026" }, { label: "HEURE DE DÉBUT", value: "09 h 00" }, { label: "HEURE DE FIN", value: "11 h 30" }, { label: "AUTEUR", value: "Hélène Mukendi" }])}</div>`,
        ...["Ordre du jour", "Déroulement", "Décisions prises", "Divers"].map((key) => pdfSection(key, `<p class="report-justified-text">${longText.repeat(3)}</p>`, { className: "report-section" })),
        reportSignatoriesPdfHtml([{ name: "Hélène Mukendi", functionTitle: "Secrétaire" }, { name: "Gérard Kalala", functionTitle: "Président du comité" }, { name: "Sœur Marie-Thérèse Ngoy", functionTitle: "Directrice" }] as never)],
    }),
  },
  {
    name: "fiche-medicale", label: "Fiche médicale", money: false,
    run: () => renderAcadPdfPreview({ filename: "fiche-medicale.pdf", title: "FICHE MÉDICALE", school, year, singlePageFit: true, sections: medicalRecordPdfSections({ id: "e1", matricule: "AC-001", nom: "Mbuyi", postnom: "Kabeya", prenom: "Aline", className: "7ème CTEB", sexe: "F", birthDate: "2012-04-05", photoUrl: photoDataUrl() } as never, { id: "e1", studentId: "e1", bloodGroup: "O+", rhesus: "+", height: "152 cm", weight: "44 kg", medicalHistory: "Paludisme en 2024", allergies: "Arachides, pénicilline", chronicDiseases: "Asthme léger", currentTreatments: "Ventoline si crise", disabilityOrSpecialNeed: "Aucun", vaccinations: "À jour (rougeole, fièvre jaune)", medicalObservations: "Éviter l'effort prolongé au soleil.", emergencyContactName: "Mme Kabeya", emergencyContactPhone: "+243 99 000 00 01", emergencyContactRelationship: "Mère", attendingPhysician: "Dr Ilunga", physicianPhone: "+243 81 111 11 11", referenceHealthCenter: "Centre de santé Sainte-Thérèse", createdAt: "2026-07-01T00:00:00.000Z", updatedAt: "2026-07-30T00:00:00.000Z" } as never) }),
  },
  {
    name: "statistiques", label: "Statistiques (secrétariat)", money: false,
    run: () => renderAcadPdfPreview({ filename: "statistiques.pdf", title: "STATISTIQUES", school, year, subtitle: "Toute l'école", sections: [
      pdfSection("Synthèse", pdfInfoGrid([{ label: "Élèves", value: "412" }, { label: "Filles", value: "214" }, { label: "Garçons", value: "198" }, { label: "Fiches médicales", value: "380" }, { label: "Allergies", value: "27" }, { label: "Maladies chroniques", value: "9" }]), { className: "statistics-summary-pdf-section" }),
      pdfSection("Par classe", pdfTable([{ header: "Classe", render: (row: string[]) => row[0] }, { header: "Filles", render: (row: string[]) => row[1], align: "right" }, { header: "Garçons", render: (row: string[]) => row[2], align: "right" }, { header: "Total", render: (row: string[]) => row[3], align: "right" }], Array.from({ length: 12 }, (_, index) => [`${(index % 6) + 1}ème ${index < 6 ? "Primaire" : "Humanité"}`, String(10 + index), String(12 + index), String(22 + 2 * index)]), "Aucune classe."), { className: "statistics-pdf-section" }),
    ] }),
  },
  {
    name: "horaire-publie", label: "Horaire publié (paysage)", money: false,
    run: () => exportPublishedTimetablePdf({ school, year, filters: {} as never, rows: Array.from({ length: 30 }, (_, index) => ({ dayOfWeek: (["monday", "tuesday", "wednesday", "thursday", "friday"] as const)[index % 5], periodLabel: `${(index % 6) + 1}e heure`, startTime: "07:30", endTime: "08:20", classLabel: "2ème Humanité Pédagogie", subjectLabel: index % 7 === 3 ? "Prière" : ["Français", "Mathématiques", "Géographie", "Éducation civique"][index % 4], teacherDisplayName: `${firstNames[index % 10]} ${lastNames[index % 10]}`, kind: index % 7 === 3 ? "blocked" : index % 11 === 5 ? "free" : "course" })) as never }),
  },
  {
    name: "fiche-cotation", label: "Fiche de cotation", money: false,
    run: () => exportTeacherGradesPdf({
      school: { ...(school as object) } as never, year, teacher: { id: "t1", fullName: "Aline Kabeya", schoolId: "ecole-fictive", schoolYearId: "annee-fictive" },
      assignment: { id: "a1", teacherId: "t1", classId: "c1", subjectId: "s1", schoolId: "ecole-fictive", schoolYearId: "annee-fictive" },
      schoolClass: { id: "c1", name: "4ème Humanité Littéraire", schoolId: "ecole-fictive", schoolYearId: "annee-fictive" }, subject: { id: "s1", name: "Géographie", schoolId: "ecole-fictive", schoolYearId: "annee-fictive" },
      students: Array.from({ length: 31 }, (_, index) => ({ id: `s${index}`, schoolId: "ecole-fictive", schoolYearId: "annee-fictive", nom: lastNames[index % 10], postnom: lastNames[(index + 2) % 10], prenom: firstNames[index % 10], classId: "c1", status: "ACTIVE" })),
      entries: [{ id: "e1", studentId: "s0", gradingSlot: "period_1", score: 14, status: "graded", classId: "c1", subjectId: "s1", schoolId: "ecole-fictive", schoolYearId: "annee-fictive" }, { id: "e2", studentId: "s1", gradingSlot: "period_1", score: null, status: "absent", classId: "c1", subjectId: "s1", schoolId: "ecole-fictive", schoolYearId: "annee-fictive" }],
    } as never),
  },
  {
    name: "cotes-consolidees", label: "Tableau de cotes (consolidé)", money: false,
    run: () => { const classes = [consolidatedClass(0, 34), consolidatedClass(1, 12)]; return exportConsolidatedGradesPdf({ report: classes[0].report as never, className: classes[0].className, classes: classes as never, school, year, tab: "grades", filter: { mode: "period", choice: "period_1", placeSlot: "period_1" } as never }); },
  },
  { name: "eleves-conseiller", label: "Liste des élèves (conseillers)", money: false, run: () => exportAdvisorStudentsPdf(school, year, Array.from({ length: 22 }, (_, index) => ({ id: `a${index}`, name: `${lastNames[index % 10]} ${lastNames[(index + 1) % 10]} ${firstNames[index % 10]}`, matricule: `MAT-${2000 + index}`, className: "1ère Humanité", section: "Humanités", gender: index % 2 ? "M" : "F", status: "active", option: index % 2 ? "Commerciale" : "Pédagogie" })), ["Section : Humanités"]) },
  { name: "fiche-visite", label: "Fiche de visite de classe", money: false, run: () => downloadClassVisitPdf({ id: "v1", classId: "c1", className: "5ème Primaire B", section: "Primaire", teacherId: "t1", teacherName: "Jérôme Ngoy", subjectId: "s1", subjectName: "Français", visitDate: "2026-12-10", strengths: longText, improvements: longText, advice: longText, nextVisitDate: "2027-01-20", authorId: "x", authorName: "Gérard Kalala", authorFunction: "Conseiller pédagogique", sentAt: "2026-12-11", replySentAt: "2026-12-12", replyText: "Merci pour vos conseils ; j'en tiendrai compte dès la semaine prochaine." } as never, school, year) },
  { name: "note-suivi", label: "Note de suivi (orientation)", money: false, run: () => downloadOrientationNotePdf({ id: "n1", studentName: "Zoé Mbuyi", className: "2ème Humanité", noteDate: "2026-12-09", content: longText.repeat(2), authorName: "Béatrice Lukusa", section: "Humanités" } as never, "Entretien individuel", school, year) },
  {
    name: "liste-eleves-ecole", label: "Liste des élèves (école entière, 600 élèves)", money: false,
    run: () => exportStudentsPdf(school, year, Array.from({ length: 600 }, (_, index) => ({ ...(students[index % 64] as object), id: `grand-${index}`, matricule: `MAT-${10000 + index}` })) as never, ["Toutes les classes"]),
  },
  genericList("presence-hebdo", "Fiche hebdomadaire de présence (2 classes)", "Fiche hebdomadaire de présence", ["N°", "Nom et post-nom", ...days], Array.from({ length: 40 }, (_, index) => [String((index % 20) + 1), `${lastNames[index % 10]} ${lastNames[(index + 5) % 10]} ${firstNames[index % 10]}`, ...days.map((_, day) => statusChoices[(index + day) % 5])]), { breaks: true }),
  genericList("rapport-disciplinaire", "Rapport disciplinaire", "Rapport disciplinaire", ["N°", "Élève", "Classe", "Date", "Motif", "Sanction"], Array.from({ length: 24 }, (_, index) => [String(index + 1), `${lastNames[index % 10]} ${firstNames[index % 10]}`, "4ème Humanité", `1${index % 9}/12/2026`, index % 2 ? "Retards répétés (3 fois cette semaine)" : "Bavardage pendant l'évaluation", index % 3 ? "Avertissement" : "Exclusion d'un jour"])),
);


// ---------------- PDF d'argent (restent en image dans l'application tant que Pacifique n'a pas dit oui) ----------------
const usd = (value: number) => formatCurrencyMoney(value, "USD");
const cdf = (value: number) => formatCurrencyMoney(value, "CDF");
const payments = Array.from({ length: 18 }, (_, index) => ({
  id: `pay-${index}`, schoolId: "ecole-fictive", schoolYearId: "annee-fictive", studentId: `eleve-${index}`, feeTypeId: "frais-1", feeName: index % 2 ? "Frais scolaires" : "Frais de bulletin",
  amount: index % 2 ? 125.75 + index : 45000 + index * 1250.5, currency: index % 2 ? "USD" : "CDF", paidAt: `2026-12-${String(1 + index).padStart(2, "0")}`, createdAt: `2026-12-${String(1 + index).padStart(2, "0")}T10:00:00.000Z`,
  receiptNumber: `REC-2026-${String(100 + index)}`, cashierName: "Hélène Mukendi",
})) as never[];
const expenses = Array.from({ length: 6 }, (_, index) => ({
  id: `dep-${index}`, schoolId: "ecole-fictive", schoolYearId: "annee-fictive", amount: index % 2 ? 37.5 * (index + 1) : 82500 * (index + 1), currency: index % 2 ? "USD" : "CDF",
  category: "Fournitures", description: `Achat de craies et cahiers n° ${index + 1}`, beneficiary: "Librairie Saint-Paul", paymentMethod: "Espèces", reference: `DEP-${index + 1}`,
  spentAt: `2026-12-1${index}`, createdAt: `2026-12-1${index}T08:00:00.000Z`, cashierName: "Hélène Mukendi",
})) as never[];

function moneyTable(name: string, label: string, title: string, headers: string[], rows: string[][], footer?: string[], options: { orientation?: "portrait" | "landscape" } = {}): Case {
  return {
    name, label, money: true,
    run: () => renderAcadPdfPreview({
      filename: `${name}.pdf`, title, school, year, subtitle: "Critère : tous", orientation: options.orientation,
      sections: [pdfSection("Synthèse", pdfInfoGrid([{ label: "Total payé (USD)", value: usd(rows.length * 125.75) }, { label: "Total payé (CDF)", value: cdf(rows.length * 45000) }, { label: "Lignes", value: String(rows.length) }])),
        pdfSection("Détail", pdfTable(headers.map((header, column) => ({ header, render: (row: string[]) => row[column], align: column >= 2 ? "right" as const : undefined })), rows, "Aucune ligne.",
          footer ? { footerHtml: `<tr>${footer.map((cell) => `<td><span class="cell-inner">${cell}</span></td>`).join("")}</tr>` } : {}))],
    }),
  };
}

const amountRows = Array.from({ length: 22 }, (_, index) => [`${lastNames[index % 10]} ${firstNames[index % 10]}`, index % 3 ? "3ème Primaire" : "2ème Humanité", usd(250 + index * 12.25), cdf(450000 + index * 15250.5), usd(index * 7.5)]);

cases.push(
  { name: "justificatif-depense", label: "Justificatif de dépense", money: true, run: () => generateExpensePdf(expenses[0], school, year, "Hélène Mukendi") },
  { name: "recu-remboursement", label: "Reçu de remboursement", money: true, run: () => generateRefundPdf({ receiptNumber: "RMB-2026-0007", amount: 152500.5, currency: "CDF", paymentMethod: "Espèces", cashierName: "Hélène Mukendi", createdAt: "2026-12-15T09:00:00.000Z" }, { nom: "Mbuyi", postnom: "Lukusa", prenom: "Gérard", matricule: "MAT-1001" }, "3ème Primaire", "2ème Primaire", school, year) },
  {
    name: "bulletin-paie", label: "Bulletin de paie", money: true,
    run: () => printPersonnelPaymentPdf({ id: "pp1", kind: "salary", beneficiaryName: "Jérôme Ngoy", beneficiaryJobTitle: "Enseignant", beneficiaryHasAccount: true, reference: "PAIE-2026-12-007", paidAt: "2026-12-20", currency: "USD", periodMonth: 12, periodYear: 2026, amount: 450, recoveredAmount: 50, recoveries: [{ reference: "AV-2026-003", paidAt: "2026-11-05", amount: 50 }], deduction: 12.5, deductionReason: "Retards répétés", cnss: 15.75, tax: 21.6, netPaid: 350.15, description: "Salaire de décembre", createdAt: "2026-12-20T10:00:00.000Z" } as never, school),
  },
  {
    name: "justificatif-avance", label: "Justificatif d'avance sur salaire", money: true,
    run: () => printPersonnelPaymentPdf({ id: "pp2", kind: "advance", beneficiaryName: "Béatrice Kabeya", beneficiaryJobTitle: "Secrétaire", beneficiaryHasAccount: true, reference: "AV-2026-004", paidAt: "2026-12-02", currency: "CDF", amount: 250000, recoveredAmount: 75000.5, recoveries: [], deduction: 0, cnss: 0, tax: 0, netPaid: 0, description: "Avance pour frais médicaux", createdAt: "2026-12-02T10:00:00.000Z" } as never, school),
  },
  {
    name: "rapport-financier", label: "Rapport financier", money: true,
    run: () => exportReportPdf(school, year, "2026-12-01", "2026-12-31", "Toutes les sections", false, totalsByRecordedCurrency(payments as never), totalsByRecordedCurrency(expenses as never), 61.5, payments as never, expenses as never, students as never, [], [{ id: "ci1", schoolId: "ecole-fictive", schoolYearId: "annee-fictive", category: "Don", amount: 300, currency: "USD", entryDate: "2026-12-05", source: "Association des anciens", paymentMethod: "Espèces", description: "Don pour la bibliothèque", createdAt: "2026-12-05T10:00:00.000Z" }] as never),
  },
  {
    name: "tableau-de-bord-ecole", label: "Tableau de bord de l'école (Accueil)", money: true,
    run: () => exportDashboardReportPdf({
      school: { ...(school as object), currency: "CDF" } as never, year: { ...(year as object), currency: "CDF" } as never, sectionLabel: "Toutes les sections", dateLabel: "Année scolaire complète",
      recoveryRate: 60, totalPayments: 12_000_000, arrearsCollections: [{ currency: "USD", amount: 50 }], totalExpenses: 800_000, official: 24_000_000, reduction: 4_000_000, expected: 20_000_000, remaining: 8_000_000,
      transactions: Array.from({ length: 12 }, (_, index) => ({ id: `t-${index}`, type: "Paiement", label: "Caisse fictive", amount: 1_000_000 + index * 2500.5, currency: "CDF" as const, date: "2026-11-05" })),
      classRows: Array.from({ length: 20 }, (_, index) => ({ className: `Classe fictive ${index + 1}`, girls: 2, boys: 3, total: 5 })),
      totalGirls: 40, totalBoys: 60, totalStudents: 100, totalClasses: 20, totalParents: 80, administrators: 1, cashiers: 2, disciplineDirectors: 1,
      feeProgressRows: Array.from({ length: 16 }, (_, index) => ({ name: `Frais fictif ${index + 1}`, official: 1_500_000, reduction: 250_000, expected: 1_250_000, paid: 750_000, remaining: 500_000, rate: 60 })),
      feeShares: [{ name: "Frais payés", amount: 12_000_000, percentage: 60 }, { name: "Impayés", amount: 8_000_000, percentage: 40 }],
      transactionChartRows: Array.from({ length: 5 }, (_, index) => ({ date: `2026-11-0${index + 1}`, label: `${index + 1} nov.`, payments: (index + 1) * 1_000_000, expenses: index * 100_000 })),
      transactionPeriodLabel: "5 derniers jours",
    } as never),
  },
  {
    name: "tableau-de-bord-coordination", label: "Tableau de bord de la coordination", money: true,
    run: () => { const ecole = { id: "school-fictif", name: "École fictive B", currency: "USD" }; return exportCoordinationDashboardPdf({
      coordination: { id: "coord", name: "Coordination des écoles « Lumière »", referenceSchoolYear: "2026-2027" } as never, schools: [ecole as never], selectedSchoolId: ecole.id,
      stats: { alignedSchoolIds: [ecole.id], excludedSchoolIds: [], students: [], feeTypes: [], payments: [], expenses: [], cashInflows: [], totalStudents: 90, totalClasses: 18, totalParents: 75, administrators: 1, cashiers: 2, disciplineDirectors: 1,
        classRows: Array.from({ length: 18 }, (_, index) => ({ schoolId: ecole.id, schoolName: ecole.name, className: `Classe ${index + 1}`, girls: 2, boys: 3, total: 5 })), totalGirls: 36, totalBoys: 54,
        financialGroups: [{ currency: "USD", official: 1200.5, reduction: 120.25, expected: 1080.25, paid: 720.75, expenses: 150, cashInflows: 100, remaining: 359.5, recoveryRate: 67,
          feeProgressRows: Array.from({ length: 12 }, (_, index) => ({ name: `Frais fictif ${index + 1}`, official: 100, reduction: 10, expected: 90, paid: 60.5, remaining: 29.5, rate: 67 })),
          feeShares: [{ name: "Frais payés", amount: 720.75, percentage: 67 }, { name: "Impayés", amount: 359.5, percentage: 33 }], payments: [], expenseRows: [], cashInflowRows: [] }] } as never,
      arrearsCollections: [{ currency: "USD", amount: 12 }], sectionLabel: "Toutes les sections", dateLabel: "Année scolaire active",
      transactions: [{ id: "t1", type: "Paiement", label: "École fictive B", amount: 60.25, currency: "USD", date: "2026-11-05" }],
      chartGroups: [{ currency: "USD", rows: Array.from({ length: 5 }, (_, index) => ({ date: `2026-11-0${index + 1}`, label: `${index + 1} nov.`, payments: (index + 1) * 100, expenses: index * 20 })) }],
      transactionPeriodLabel: "5 derniers jours", showTransactionCharts: true,
    } as never); },
  },
  moneyTable("controle-paiements", "Contrôle des paiements", "Contrôle des paiements", ["Élève", "Classe", "Payé (USD)", "Payé (CDF)", "Reste (USD)"], amountRows, ["Total", "", usd(22 * 250 + 12.25 * 231), cdf(22 * 450000 + 15250.5 * 231), usd(7.5 * 231)]),
  moneyTable("rapport-arrieres", "Rapport d'arriérés", "Rapport d'arriérés", ["Élève", "Classe", "Arriérés (USD)", "Arriérés (CDF)", "Payé (USD)"], amountRows.slice(0, 12)),
  moneyTable("historique-paiements", "Historique individuel des paiements", "Historique individuel des paiements", ["Date", "Type de frais", "Montant (USD)", "Montant (CDF)", "Reçu"], Array.from({ length: 9 }, (_, index) => [`0${index + 1}/12/2026`, "Frais scolaires", usd(125.75 + index), cdf(45000 + index * 1250.5), `REC-${100 + index}`])),
  moneyTable("repartition-frais", "Répartition des frais", "Répartition des frais", ["Type de frais", "Classe", "Montant (USD)", "Montant (CDF)", "Part"], Array.from({ length: 10 }, (_, index) => [`Frais ${index + 1}`, "Toutes", usd(15.5 * (index + 1)), cdf(30250.5 * (index + 1)), `${10 + index} %`])),
  moneyTable("prises-en-charge", "Prises en charge (paysage)", "Prises en charge", ["Bénéficiaire", "Tiers payant", "Réduction (USD)", "Engagement (CDF)", "Reste (USD)"], amountRows.slice(0, 8), undefined, { orientation: "landscape" }),
  ...(["payments", "expenses"] as const).map((kind): Case => ({
    // Vrai code de l'application (exports financiers de la Coordination), USD et CDF au centime.
    name: `coordination-${kind === "payments" ? "paiements" : "depenses"}`, label: `${kind === "payments" ? "Paiements" : "Dépenses"} — Coordination`, money: true,
    run: () => {
      const schools = [{ id: "sa", name: "École fictive « Lumière »", currency: "USD" }, { id: "sb", name: "Complexe scolaire N'Djili", currency: "CDF" }];
      const studentsCoord = Array.from({ length: 6 }, (_, index) => ({ id: `st${index}`, schoolId: index % 2 ? "sb" : "sa", nom: index === 0 ? "N'Kulu" : `Élève${index}`, postnom: "Mbaya", prenom: "Grâce" }));
      const payments = Array.from({ length: 10 }, (_, index) => ({ id: `p${index}`, schoolId: index % 2 ? "sb" : "sa", studentId: `st${index % 6}`, currency: index % 2 ? "CDF" : "USD", amount: index % 2 ? 125000.5 + index * 1000.25 : 12.75 + index * 3.33, paidAt: `2026-12-${String(index + 1).padStart(2, "0")}` }));
      const expenses = Array.from({ length: 6 }, (_, index) => ({ id: `d${index}`, schoolId: index % 2 ? "sb" : "sa", currency: index % 2 ? "CDF" : "USD", amount: index % 2 ? 48500.75 * index : 9.99 * (index + 1), category: "other", categoryDetail: "Fournitures", description: "Craie et cahiers — achat fictif", spentAt: `2026-12-1${index}` }));
      return exportCoordinationFinancialTransactions({ kind, source: "control", coordination: { id: "coord", name: "Coordination des écoles « Lumière »" } as never, schools: schools as never, selectedSchoolId: "", students: studentsCoord as never, payments: payments as never, expenses: expenses as never, filtersLabel: "Toutes les classes" });
    },
  })),
  moneyTable("controle-coordination", "Contrôle (coordination) et historiques", "Contrôle", ["Élève", "École", "Payé (USD)", "Payé (CDF)", "Reste (USD)"], amountRows.slice(0, 15)),
  // Mise en page des tableaux des PDF d'argent (22/12/2026) : VRAI code de l'application (constructeurs de sections
  // utilisés par les écrans Contrôle, Coordination et Personnel), données fictives, USD et CDF au centime.
  ...(["USD", "CDF"] as const).map((currency): Case => ({
    name: `arrieres-controle-${currency.toLowerCase()}`, label: `Rapport d'arriérés (Contrôle) — ${currency}`, money: true,
    run: () => {
      const arrearsStudents = Array.from({ length: 14 }, (_, index) => ({ id: `ar${index}`, nom: index === 0 ? "N'Kulu" : lastNames[index % 10], postnom: lastNames[(index + 4) % 10], prenom: firstNames[index % 10], matricule: `ACD-27-${String(200 + index).padStart(4, "0")}`, className: ["8ème CTEB A", "4ème Humanité", "7ème CTEB"][index % 3], option: index % 3 === 1 ? "Mécanique" : undefined }));
      const details = Object.fromEntries(arrearsStudents.map((student, index) => [student.id, [0, 1].map((n) => ({ schoolYearId: `y${n}`, yearName: n ? "2024-2025" : "2025-2026", studentId: student.id, feeTypeId: `f${n}`, feeName: n ? "Frais de fonctionnement" : "Minerval annuel", expected: currency === "USD" ? 250.75 + index : 450000.5 + index * 1000.25, paid: currency === "USD" ? 100.25 + n : 150000.75 + n * 0.5, remaining: currency === "USD" ? 150.5 + index - n : 299999.75 + index * 1000.25 - n * 0.5, currency }))]));
      return renderAcadPdfPreview({ filename: `arrieres-${currency}.pdf`, title: "Rapport d'arriérés", school, year, subtitle: `Devise : ${currency}`, sections: controlArrearsPdfSections(arrearsStudents as never, details as never, currency) });
    },
  })),
  {
    name: "arrieres-historiques", label: "Arriérés des années antérieures (fiche élève)", money: true,
    run: () => renderAcadPdfPreview({ filename: "arrieres-historiques.pdf", title: "Fiche financière", school, year, sections: [historicalArrearsPdfSection(Array.from({ length: 6 }, (_, index) => ({ schoolYearId: `y${index}`, yearName: `202${index % 3}-202${(index % 3) + 1}`, studentId: "s", feeTypeId: `f${index}`, feeName: index % 2 ? "Frais de fonctionnement" : "Minerval annuel", expected: index % 2 ? 450000.5 : 250.75, paid: index % 2 ? 150000.25 : 100.1, remaining: index % 2 ? 300000.25 : 150.65, currency: index % 2 ? "CDF" : "USD" })) as never)] }),
  },
  {
    name: "historique-paie", label: "Historique salaire / prime (Coordination)", money: true,
    run: () => {
      const schools = [{ id: "sa", name: "École fictive « Lumière »" }, { id: "sb", name: "Complexe scolaire N'Djili" }];
      const entries = Array.from({ length: 16 }, (_, index) => ({ id: `pp${index}`, schoolId: index % 2 ? "sb" : "sa", paidAt: `2026-12-${String(1 + index).padStart(2, "0")}`, kind: index % 3 ? "salary" : "bonus", beneficiaryName: `${lastNames[index % 10]} ${firstNames[index % 10]}`, reference: `PAIE-2026-12-${String(index + 1).padStart(3, "0")}`, currency: index % 2 ? "CDF" : "USD", amount: index % 2 ? 520000.5 + index * 1000.25 : 310.45 + index * 3.33, netPaid: index % 2 ? 494000.35 + index * 1000.25 : 289.95 + index * 3.33 }));
      return renderAcadPdfPreview({ filename: "historique-paie.pdf", title: "Historique salaire / prime", school, year, orientation: "landscape", sections: personnelPayrollHistoryPdfSections(entries as never, schools as never) });
    },
  },
);

declare global {
  interface Window {
    AcadeaPdfEssai: { cases: Array<Omit<Case, "run">>; run(name: string, vector: boolean): Promise<void> };
  }
}

window.AcadeaPdfEssai = {
  cases: cases.map(({ name, label, money }) => ({ name, label, money })),
  async run(name, vector) {
    const found = cases.find((item) => item.name === name);
    if (!found) throw new Error(`Cas inconnu : ${name}`);
    setPdfVectorTextOverride(vector);
    essaiApres = vector;
    try {
      await found.run();
    } finally {
      setPdfVectorTextOverride(null);
    }
  },
};

void [printParentsDirectoryPdf, exportPublishedTimetablePdf, exportFilteredStudySchedulePdf, exportCorrespondenceListPdf, exportSecretaryReportListPdf, previewOutgoingCorrespondence, exportAdvisorStudentsPdf, downloadClassVisitPdf, downloadOrientationNotePdf, exportTeacherGradesPdf, exportConsolidatedGradesPdf, printPersonnelPaymentPdf, exportReportPdf, exportDashboardReportPdf];
