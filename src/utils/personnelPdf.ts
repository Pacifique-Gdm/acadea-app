import type { PersonnelProfile, School } from "../types";
import { isArchivedPersonnel, isServicePersonnel, personnelIdentity } from "../services/personnel";
import type { PersonnelRecord } from "../services/personnel";
import { personFunctionLabel } from "./roleLabels";
import { escapePdfHtml, pdfSection, pdfTable, renderAcadPdfPreview } from "./pdf";
import { sexLabel } from "./sexLabel";
import { personnelSectionsLabel } from "./personnelSections";
import { terminalNumber } from "./terminalNumber";

function personnelDate(value: unknown) {
  if (!value) return "-";
  const timestamp = value as { toDate?: () => Date; toMillis?: () => number };
  const date = typeof timestamp.toDate === "function"
    ? timestamp.toDate()
    : typeof timestamp.toMillis === "function"
      ? new Date(timestamp.toMillis())
      : new Date(value as string | number | Date);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("fr-FR");
}

function value(value: unknown) {
  if (value === undefined || value === null || value === "") return "-";
  if (typeof value === "string" || typeof value === "number") return String(value);
  return "-";
}

function lines(rows: Array<{ label: string; value: unknown }>) {
  return `<div class="personnel-lines">${rows.map((row) => `
    <div class="personnel-line">
      <span>${escapePdfHtml(row.label)}&nbsp;:</span>
      <strong>${escapePdfHtml(value(row.value))}</strong>
    </div>`).join("")}</div>`;
}

function genderLabel(gender?: PersonnelProfile["gender"]) {
  return sexLabel(gender) || "-";
}

export async function printPersonnelListPdf(school: School, personnel: PersonnelRecord[], status: "active" | "archived", printedAt = new Date()) {
  const archived = status === "archived";
  return renderAcadPdfPreview({ vectorText: true,
    filename: `liste-personnel-${archived ? "archive" : "actif"}.pdf`, title: `Liste du personnel ${archived ? "archivé" : "actif"}`, school, generatedAt: printedAt,
    sections: [pdfTable([
      { header: "Nom", render: (item) => item.name },
      { header: "Matricule", render: (item) => item.matricule || "-" },
      { header: "N° terminal", render: (item) => terminalNumber(item.matricule) || "-" },
      { header: "Fonction", render: (item) => isServicePersonnel(item) ? item.jobTitle : personFunctionLabel(item) },
      // « — » au lieu de « Non renseignées » : tient sur une ligne (demande de Pacifique, 22/12/2026).
      { header: "Sections", render: (item) => personnelSectionsLabel(item) || "—" },
      { header: "Téléphone", render: (item) => item.phone || "Non renseigné" },
      // Pas de colonne E-mail : ce n'est que l'identifiant de connexion d'Acadéa, inutile sur papier (Pacifique, 22/12/2026).
      { header: "Statut", render: () => archived ? "Archivé" : "Actif" },
    ], personnel, "Aucun personnel correspondant au filtre sélectionné.", { fitContent: true })],
  });
}

export async function printPersonnelProfilePdf(school: School, personnel: PersonnelRecord, profileOrPrintedAt?: PersonnelProfile | Date, requestedPrintedAt = new Date(), context?: { personnelSchoolName?: string }) {
  const profile = profileOrPrintedAt instanceof Date ? undefined : profileOrPrintedAt;
  const printedAt = profileOrPrintedAt instanceof Date ? profileOrPrintedAt : requestedPrintedAt;
  const identity = personnelIdentity(personnel, profile);
  const role = isServicePersonnel(personnel) ? personnel.jobTitle : personFunctionLabel(personnel);
  const sections = personnelSectionsLabel(personnel) || "-";
  const birthDateAndPlace = [personnelDate(profile?.birthDate), value(profile?.birthPlace)].filter((item) => item !== "-").join(" à ") || "-";
  const photo = profile?.photoUrl
    ? `<img src="${escapePdfHtml(profile.photoUrl)}" alt="Photo du personnel" />`
    : '<span aria-label="Photo non renseignée">-</span>';

  return renderAcadPdfPreview({ vectorText: true,
    filename: `fiche-personnel-${personnel.id}.pdf`,
    title: "FICHE INDIVIDUELLE DU PERSONNEL",
    centerDocumentTitle: true,
    showGeneratedAt: false,
    school,
    generatedAt: printedAt,
    sections: [
      pdfSection("IDENTIFICATION", `<div class="personnel-identification-layout"><div>${lines([
        { label: "Matricule", value: profile?.matricule || personnel.matricule },
        { label: "Numéro pour le terminal", value: terminalNumber(profile?.matricule || personnel.matricule) },
        { label: "Nom", value: identity.lastName },
        { label: "Post-nom", value: identity.middleName },
        { label: "Prénom", value: identity.firstName },
        { label: "Sexe", value: genderLabel(profile?.gender) },
        { label: "Date et lieu de naissance", value: birthDateAndPlace },
      ])}</div><div class="personnel-photo-box"><span class="personnel-photo-label">PHOTO</span>${photo}</div></div>`, { className: "personnel-identification" }),
      pdfSection("COORDONNÉES", lines([
        { label: "Téléphone", value: personnel.phone },
        // Pas d'e-mail : identifiant de connexion d'Acadéa, inutile sur papier (Pacifique, 22/12/2026).
        { label: "Adresse", value: profile?.address ?? (isServicePersonnel(personnel) ? undefined : personnel.address) },
      ]), { className: "personnel-coordinates" }),
      pdfSection("SITUATION PROFESSIONNELLE", lines([
        { label: "Fonction", value: !isServicePersonnel(personnel) && personnel.role === "study_director" ? role : profile?.jobTitle || role },
        ...(context?.personnelSchoolName ? [{ label: "École", value: context.personnelSchoolName }] : []),
        { label: "Date d’engagement", value: personnelDate(profile?.engagementDate) },
        { label: "Type de contrat", value: profile?.contractType },
        { label: "Sections", value: sections },
        { label: "Statut", value: isArchivedPersonnel(personnel) ? "Archivé" : "Actif" },
      ]), { className: "personnel-professional" }),
      pdfSection("FORMATION ET QUALIFICATIONS", lines([
        { label: "Niveau d’études", value: profile?.educationLevel },
        { label: "Diplôme", value: profile?.diploma },
        { label: "Spécialité", value: profile?.specialty },
        { label: "Établissement", value: profile?.trainingInstitution },
        { label: "Année d’obtention", value: profile?.graduationYear },
      ]), { className: "personnel-training" }),
      pdfSection("INFORMATIONS COMPLÉMENTAIRES", lines([
        { label: "Personne à contacter", value: profile?.emergencyContactName },
        { label: "Lien avec la personne", value: profile?.emergencyContactRelationship },
        { label: "Téléphone", value: profile?.emergencyContactPhone },
      ]), { className: "personnel-additional" }),
      pdfSection("OBSERVATIONS", `<p class="personnel-observations">${profile?.observations ? escapePdfHtml(profile.observations) : "&nbsp;"}</p>`, { className: "personnel-observations-section" }),
      `<section class="personnel-closing">
        <p class="personnel-established-date"><strong>Date d’établissement de la fiche :</strong> ${escapePdfHtml(personnelDate(personnel.createdAt))}</p>
        <div class="personnel-signatures">
          <div><span>Signature du personnel</span></div>
          <div><span>Signature / Cachet de l’établissement</span></div>
        </div>
      </section>`,
    ],
    singlePageFit: !profile?.observations || profile.observations.length < 500,
  });
}
