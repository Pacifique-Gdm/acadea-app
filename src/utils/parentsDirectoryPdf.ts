import {  } from "./plural";
import type { School, SchoolYear } from "../types";
import {
  getParentsDirectoryEntryChildren,
  type ParentsDirectoryEntry,
} from "./parentsDirectory";
import { pdfInfoGrid, pdfTable, renderAcadPdfPreview } from "./pdf";

type PrintParentsDirectoryPdfOptions = {
  school: School;
  year: SchoolYear;
  entries: ParentsDirectoryEntry[];
  /** Classe choisie : clé du filtre, et nom écrit dans le PDF. */
  classFilter?: string;
  classFilterLabel?: string;
  printedAt?: Date;
};

type ParentsDirectoryPdfRow = {
  index: number;
  parentName: string;
  phone: string;
  childrenCount: number;
  childrenNames: string;
  classLabels: string;
};

export async function printParentsDirectoryPdf({
  school,
  year,
  entries,
  classFilter,
  classFilterLabel,
  printedAt = new Date(),
}: PrintParentsDirectoryPdfOptions) {
  const rows: ParentsDirectoryPdfRow[] = entries.map((entry, index) => {
    const children = getParentsDirectoryEntryChildren(entry, classFilter);
    const childNames = Array.from(new Set(children.map((child) => child.displayName).filter(Boolean)));
    const classLabels = Array.from(new Set(children.map((child) => child.classLabel).filter(Boolean)));

    return {
      index: index + 1,
      // Tableau PDF : « — » au lieu de « Non renseigné » (petit lot d'affichage n° 3, 23/12/2026) ; l'écran ne change pas.
      parentName: entry.parent.fullName?.trim() || "—",
      phone: entry.parent.phone?.trim() || "—",
      childrenCount: children.length,
      childrenNames: childNames.join(", ") || "—",
      classLabels: classLabels.join(", ") || "—",
    };
  });

  await renderAcadPdfPreview({ vectorText: true,
    filename: `parents-tuteurs-${year.name}.pdf`,
    title: "Liste des Parents / Tuteurs",
    school,
    year,
    subtitle: classFilterLabel ? `Classe : ${classFilterLabel}` : "Toutes les classes",
    generatedAt: printedAt,
    sections: [
      pdfInfoGrid([
        { label: "Année scolaire", value: year.name },
        { label: "Classe filtrée", value: classFilterLabel || "Toutes les classes" },
        {
          label: "Date et heure d'impression",
          value: new Intl.DateTimeFormat("fr-FR", {
            dateStyle: "short",
            timeStyle: "short",
          }).format(printedAt),
        },
      ]),
      pdfTable(
        [
          { header: "N°", render: (row) => row.index, align: "center" },
          { header: "Parent / Tuteur", render: (row) => row.parentName },
          { header: "Téléphone", render: (row) => row.phone },
          // Pas de colonne E-mail : identifiant de connexion d'Acadéa, inutile sur papier (Pacifique, 22/12/2026).
          { header: "Nombre d'enfants", render: (row) => row.childrenCount, align: "center" },
          { header: "Enfants liés", render: (row) => row.childrenNames },
          { header: "Classes", render: (row) => row.classLabels },
        ],
        rows,
        "Aucun parent ou tuteur ne correspond aux filtres appliqués.", { fitContent: true }),
    ],
  });
}
