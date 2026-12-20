// 19/12/2026 (lot « Petits défauts », demande de Pacifique) : expéditeur d'un message.
// Téléphone : le nom sur une ligne, la fonction dessous. Ordinateur : « Nom — Fonction » sur une ligne,
// le tiret collé à la fonction (espace insécable) : jamais un « — » seul sur sa ligne.
export function SenderNameAndFunction({ name, role, className = "" }: { name: string; role?: string; className?: string }) {
  if (!role) return <span className={`break-words ${className}`}>{name}</span>;
  return (
    <span className={`min-w-0 break-words ${className}`} data-expediteur>
      <span className="block sm:inline">{name}</span>
      <span className="block text-xs sm:inline sm:text-sm" data-fonction><span className="hidden sm:inline">{" —\u00a0"}</span>{role}</span>
    </span>
  );
}
