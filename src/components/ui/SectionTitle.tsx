/** compactSubtitle (Contrôle, 16/12/2026) : phrase un peu plus petite sur téléphone, pour tenir sur une ligne quand c'est possible. */
export function SectionTitle({ title, subtitle, compactSubtitle = false }: { title: string; subtitle: string; compactSubtitle?: boolean }) {
  return (
    <div className="mb-4 min-w-0" data-section-title>
      <h1 className="break-words text-2xl font-bold text-ink">{title}</h1>
      <p className={`break-words text-slate-500 ${compactSubtitle ? "text-xs sm:text-sm" : "text-sm"}`}>{subtitle}</p>
    </div>
  );
}
