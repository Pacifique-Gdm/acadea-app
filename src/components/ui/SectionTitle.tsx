/** Titre d'écran et sa note, comme « Contrôle » partout. Tailles et couleurs : styles/titres.css, la seule règle (26/12/2026). */
export function SectionTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-4 min-w-0" data-section-title>
      <h1>{title}</h1>
      <p className="note-titre">{subtitle}</p>
    </div>
  );
}
