import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ACADEA_LOGO_SVG, isCurrentOfficialLogo } from "./acadeaWordmark";

/** Logo d'Acadéa, le même partout (décision de Pacifique, 7/12/2026) : couleurs d'origine en clair, bleu éclairci et
 * « é » en or en sombre (règles dans index.html), sans plaque ni fond.
 * - logo officiel : son dessin ;
 * - aucun logo réglé, ou image illisible : l'image de secours (`children`) en clair ; en sombre, le dessin, car cette
 *   image a un fond blanc ;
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
  if (official) return drawing("block");
  const fallback = !logoUrl || failed;
  return (
    <>
      <span className={fallback ? "contents dark:hidden" : "contents"} onErrorCapture={() => setFailed(true)}>{children}</span>
      {fallback && drawing("hidden dark:block")}
    </>
  );
}
