// 11/12/2026 (demande de Pacifique) : deux écoles peuvent porter le même nom (ex. les deux « LYCÉE FRANCO-LATIN
// LAROUSSE »). Dans une liste où l'on choisit une école, le nom est suivi de l'adresse quand une autre école de la
// liste porte le même nom ; sinon le nom seul, comme avant.
type SchoolLike = { id: string; name: string; address?: string | null };

const sameName = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");

export function schoolChoiceLabel(school: SchoolLike, schools: readonly SchoolLike[]): string {
  const name = school.name ?? "";
  const twin = schools.some((other) => other.id !== school.id && sameName(other.name ?? "") === sameName(name));
  const address = typeof school.address === "string" ? school.address.trim() : "";
  if (!twin) return name;
  return address ? `${name} — ${address}` : `${name} — ${school.id}`;
}
