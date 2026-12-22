// 15/12/2026 : fiches de visite envoyées à l'enseignant, sa réponse, PDF des fiches et des notes de suivi
// (maquette acceptée par Pacifique le 14/12, captures\maquettes-visites).
import type { School, SchoolYear } from "../../types";
import { escapePdfHtml, pdfInfoGrid, pdfSection, renderAcadPdfPreview } from "../../utils/pdf";
import { formatDateAtHour } from "../../utils/roleLabels";
import type { ClassVisit, OrientationNote } from "./advisorService";

/** « 10/12/2026 ». Un instant (« …T23:44:00Z ») est lu à l'heure du téléphone, comme « à 00 h 44 » à côté. */
export function day(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return "";
  if (value.length > 10) {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
  }
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

export type VisitTone = "vert" | "bleu" | "gris" | "ambre";
export const VISIT_TONE_CLASS: Record<VisitTone, string> = {
  vert: "bg-emerald-100 text-emerald-800", bleu: "bg-blue-100 text-blue-800", gris: "bg-slate-100 text-slate-700", ambre: "bg-amber-100 text-amber-800",
};

/** Titre d'une fiche : « 3ème Scientifique · Mathématiques ». */
export const visitTitle = (visit: Pick<ClassVisit, "className" | "subjectName">) => [visit.className || "Classe", visit.subjectName].filter(Boolean).join(" · ");

/** État d'une fiche vu par le Conseiller, la Direction et l'Administrateur. */
export function visitStatus(visit: Pick<ClassVisit, "sentAt" | "replySentAt">): { tone: VisitTone; label: string } {
  if (visit.replySentAt) return { tone: "vert", label: `Réponse reçue le ${day(visit.replySentAt)}` };
  if (visit.sentAt) return { tone: "bleu", label: "Envoyée à l'enseignant, pas encore de réponse" };
  return { tone: "gris", label: "Pas envoyée à l'enseignant" };
}

/** État d'une fiche vu par l'enseignant. */
export function teacherVisitStatus(visit: Pick<ClassVisit, "teacherReadAt" | "replySentAt">): { tone: VisitTone; label: string } {
  if (visit.replySentAt) return { tone: "vert", label: `Vous avez répondu le ${day(visit.replySentAt)}` };
  if (!visit.teacherReadAt) return { tone: "ambre", label: "Nouvelle, à lire" };
  return { tone: "gris", label: "Lue, pas encore de réponse" };
}

/** « Le 11/12/2026 à 16 h 05 », puis « · modifiée le … à … » si l'enseignant a corrigé sa réponse. */
export function replyStampLabel(visit: Pick<ClassVisit, "replySentAt" | "replyUpdatedAt">) {
  if (!visit.replySentAt) return "";
  const sent = `Le ${formatDateAtHour(visit.replySentAt)}`;
  return visit.replyUpdatedAt ? `${sent} · modifiée le ${formatDateAtHour(visit.replyUpdatedAt)}` : sent;
}

/** Ligne sous le titre : « Visite du 10/12/2026 · par Mme Mbuyi · prochaine visite le 20/01/2027 ». */
export function visitDateLine(visit: Pick<ClassVisit, "visitDate" | "nextVisitDate" | "authorName">, withAuthor: boolean, authorRole = "") {
  return [`Visite du ${day(visit.visitDate)}`, withAuthor && visit.authorName ? `par ${visit.authorName}${authorRole ? `, ${authorRole}` : ""}` : "",
    visit.nextVisitDate ? `prochaine visite le ${day(visit.nextVisitDate)}` : ""].filter(Boolean).join(" · ");
}

/** 17/12/2026 (lot C) : « Créé par M. Ilunga, Préfet d'études ». Ancienne fiche ou note : fonction du conseiller. */
export function createdByLabel(item: { authorName?: string; authorFunction?: string }, advisorLabel = "Conseiller pédagogique") {
  const fn = item.authorFunction?.trim() || advisorLabel;
  const name = item.authorName?.trim();
  return name && name !== fn ? `Créé par ${name}, ${fn}` : `Créé par ${fn}`;
}
const authorText = (item: { authorName?: string; authorFunction?: string }, advisorLabel: string) => {
  const fn = item.authorFunction?.trim() || advisorLabel;
  const name = item.authorName?.trim();
  return name && name !== fn ? `${name}, ${fn}` : fn;
};

const fileSafe = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "fiche";
const paragraph = (text?: string) => `<p style="white-space:pre-line;text-align:left">${escapePdfHtml(text?.trim() || "—")}</p>`;

/** Contenu du PDF d'une fiche de visite (réponse comprise), sans le dessin : testable. */
export function classVisitPdfSections(visit: ClassVisit) {
  const reply = visit.replySentAt ? `Reçue le ${day(visit.replySentAt)}${visit.replyUpdatedAt ? `, modifiée le ${day(visit.replyUpdatedAt)}` : ""}` : visit.sentAt ? "Pas encore de réponse" : "Pas envoyée à l'enseignant";
  return [
    pdfInfoGrid([
      { label: "Enseignant", value: visit.teacherName || "Non précisé" },
      { label: "Date de la visite", value: day(visit.visitDate) || "—" },
      { label: "Prochaine visite", value: day(visit.nextVisitDate) || "—" },
      { label: "Écrite par", value: authorText(visit, "Conseiller pédagogique") },
      { label: "Section", value: visit.section || "—" },
      { label: "Réponse", value: reply },
    ], { columns: 3 }),
    pdfSection("Points forts", paragraph(visit.strengths)),
    pdfSection("À améliorer", paragraph(visit.improvements)),
    pdfSection("Conseils", paragraph(visit.advice)),
    ...(visit.replySentAt ? [pdfSection("Réponse de l'enseignant", paragraph(visit.replyText))] : []),
  ];
}

export function downloadClassVisitPdf(visit: ClassVisit, school: School, year?: SchoolYear) {
  return renderAcadPdfPreview({ vectorText: true,
    filename: `Fiche-de-visite-${fileSafe(visitTitle(visit))}-${visit.visitDate}.pdf`,
    title: "Fiche de visite de classe", subtitle: visitTitle(visit), school, year, sections: classVisitPdfSections(visit),
  });
}

/** Notes de suivi : PDF confidentiel (Conseiller d'orientation, Direction des études, Administrateur ; jamais l'enseignant). */
export const NOTE_PDF_CONFIDENTIAL = "CONFIDENTIEL : à ne pas donner aux enseignants ni aux parents.";
export function orientationNotePdfSections(note: OrientationNote, kindLabel: string) {
  return [
    pdfInfoGrid([
      { label: "Élève", value: note.studentName || "—" },
      { label: "Classe", value: note.className || "—" },
      { label: "Type", value: kindLabel },
      { label: "Date", value: day(note.noteDate) || "—" },
      { label: "Écrite par", value: authorText(note, "Conseiller d'orientation") },
      { label: "Section", value: note.section || "—" },
    ], { columns: 3 }),
    `<p style="border:1px solid #fcd34d;background:#fffbeb;color:#78350f;font-weight:700;padding:10px;margin:12px 0;text-align:left">${escapePdfHtml(NOTE_PDF_CONFIDENTIAL)}</p>`,
    pdfSection("Note", paragraph(note.content)),
  ];
}

export function downloadOrientationNotePdf(note: OrientationNote, kindLabel: string, school: School, year?: SchoolYear) {
  return renderAcadPdfPreview({ vectorText: true,
    filename: `Note-de-suivi-${fileSafe(note.studentName)}-${note.noteDate}.pdf`,
    title: "Note de suivi (orientation)", subtitle: "Document confidentiel", school, year, sections: orientationNotePdfSections(note, kindLabel),
  });
}
