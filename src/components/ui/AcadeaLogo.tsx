import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ACADEA_LOGO_SVG, isCurrentOfficialLogo } from "./acadeaWordmark";

/** Logo d'Acadéa, le même partout (décision de Pacifique, 7/12/2026) : couleurs d'origine en clair, bleu éclairci et
 * « é » en or en sombre (règles dans index.html), sans plaque ni fond.
 * - logo officiel : son dessin ;
 * - aucun logo connu (réglages pas encore arrivés, ou aucun logo réglé) ou image illisible : le même dessin, tout de
 *   suite, en clair et en sombre (7/12/2026 : plus d'image de secours ni de saut à l'ouverture) ;
 * - autre image choisie par le Super administrateur : cette image (`children`), telle quelle.
 * Les logos des écoles et des coordinations ne passent jamais par ici. */
export function AcadeaLogo({ logoUrl, label = "", className = "", children }: { logoUrl: string; label?: string; className?: string; children: ReactNode }) {
  const official = useMemo(() => isCurrentOfficialLogo(logoUrl), [logoUrl]);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [logoUrl]);
  const drawing = (visibility: string) => (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className={`${visibility} [&>svg]:block [&>svg]:h-auto [&>svg]:w-full ${className}`}
      dangerouslySetInnerHTML={{ __html: ACADEA_LOGO_SVG }}
    />
  );
  if (official || !logoUrl || failed) return drawing("block");
  return <span className="contents" onErrorCapture={() => setFailed(true)}>{children}</span>;
}
