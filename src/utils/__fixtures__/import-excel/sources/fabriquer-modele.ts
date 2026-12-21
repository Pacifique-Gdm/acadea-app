// Écrit le modèle Acadéa actuel (classes fictives) pour le faire ouvrir et réenregistrer par LibreOffice.
import { writeFileSync } from "node:fs";
import { importTemplateBytes } from "../../../../services/studentExcelFile";
import { schoolPlacementChoices } from "../../../studentExcelImport";
import type { SchoolClassRecord } from "../../../../types";
const scope = { schoolId: "s1", schoolYearId: "y1", active: true };
const classes = [{ id: "p1", name: "1ère Primaire", ...scope }, { id: "p1a", name: "1ère Primaire A", parentClassId: "p1", subClassLabel: "A", ...scope },
  { id: "p1b", name: "1ère Primaire B", parentClassId: "p1", subClassLabel: "B", ...scope }] as SchoolClassRecord[];
const options = ["Scientifique", "Commerciale"];
const choices = schoolPlacementChoices({ classChoices: ["Maternelle 3", "1ère Primaire", "3ème Primaire", "1ère Humanité"], classes, options, schoolId: "s1", schoolYearId: "y1" });
writeFileSync(process.argv[2], importTemplateBytes({ choices, options, schoolName: "C.S. Exemple" }));
