// 11/12/2026 : noms affichés aux Conseillers (même ordre que partout dans Acadéa).
// Élève : « Nom Post-nom Prénom » (champs nom, postnom, prenom). Enseignant : le nom de son compte (users.name).
// Aucun mot n'est retiré ni corrigé : un Nom identique au Post-nom est un vrai nom (décision de Pacifique).
const text = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

export function studentDisplayName(student) {
  return [text(student?.nom), text(student?.postnom), text(student?.prenom)].filter(Boolean).join(" ")
    || text(student?.fullName)
    || [text(student?.lastName), text(student?.firstName)].filter(Boolean).join(" ")
    || text(student?.name)
    || "Élève";
}

export function teacherDisplayName(teacher, teacherUser) {
  return text(teacherUser?.name)
    || text(teacher?.fullName)
    || [text(teacher?.lastName), text(teacher?.firstName)].filter(Boolean).join(" ")
    || "Enseignant";
}
