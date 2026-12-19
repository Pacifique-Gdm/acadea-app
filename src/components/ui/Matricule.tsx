// Demande de Pacifique (18/12/2026) : un matricule ne se coupe JAMAIS (vu « ACD-27- » puis « 0162 » sur deux lignes).
// Il reste sur une seule ligne, partout où il est affiché ; le texte copié reste exactement le matricule.
export function Matricule({ value }: { value?: string | null }) {
  if (!value) return null;
  return <span className="whitespace-nowrap" data-matricule>{value}</span>;
}
