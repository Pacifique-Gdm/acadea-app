import { useEffect, useMemo, useState } from "react";
import { AcadeaLogo } from "../ui/AcadeaLogo";
import { ACADEA_TAGLINE_SVG, isCurrentOfficialLogo } from "../ui/acadeaWordmark";

// shadow={false} : logo posé à plat sur le blanc, sans ombre (écran de connexion) ; éclairci de 2 % pour que
// son fond presque blanc (253) devienne blanc pur : aucun carré visible autour du logo.
// Logo officiel actuel : son dessin exact, en bleu éclairci en mode sombre (AcadeaLogo). Autre logo : son image.
// Réglages pas encore arrivés, aucun logo réglé ou image illisible : le même dessin officiel tout de suite, à la même
// taille et à la même place (7/12/2026) ; aucune lecture ni attente en plus.
// slogan : dessiné sous le logo d'Acadéa (connexion), exactement à la largeur du mot ; pas sous une autre image, qui peut avoir le sien.
export function PlatformLogoSlot({ logoUrl, compact = false, shadow = true, slogan = false }: { logoUrl: string; compact?: boolean; shadow?: boolean; slogan?: boolean }) {
  const [logoShape, setLogoShape] = useState<"horizontal" | "vertical" | "balanced">("balanced");
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setLogoShape("balanced");
    setBroken(false);
  }, [logoUrl]);
  const official = useMemo(() => !logoUrl || isCurrentOfficialLogo(logoUrl), [logoUrl]) || broken;
  const logoSource = logoUrl || "/acadea-icon.png";

  const containerClass =
    logoShape === "horizontal"
      ? compact
        ? "max-w-[220px] min-h-14"
        : "max-w-[320px] min-h-[72px] sm:max-w-[380px] sm:min-h-[88px]"
      : logoShape === "vertical"
        ? compact
          ? "max-w-[120px] min-h-20"
          : "max-w-[150px] min-h-[112px] sm:max-w-[180px] sm:min-h-[136px]"
        : compact
          ? "max-w-[150px] min-h-16"
          : "max-w-[210px] min-h-[88px] sm:max-w-[240px] sm:min-h-[108px]";
  const imageClass =
    logoShape === "horizontal"
      ? compact
        ? "max-h-14"
        : "max-h-20 sm:max-h-24"
      : logoShape === "vertical"
        ? compact
          ? "max-h-20"
          : "max-h-32 sm:max-h-40"
        : compact
          ? "max-h-16"
          : "max-h-24 sm:max-h-28";

  // Déjà lu par les lecteurs d'écran dans le titre de la page. Toujours à la largeur du dessin officiel (250 px sur ordinateur).
  const sloganLine = slogan && official && <div aria-hidden="true" className="mx-auto w-full max-w-[190px] lg:max-w-[250px] -mt-2 max-lg:[@media(max-height:600px)]:mt-0 max-lg:[@media(max-height:600px)]:max-w-[150px] lg:-mt-3" dangerouslySetInnerHTML={{ __html: ACADEA_TAGLINE_SVG }} />;

  if (official) {
    // Image illisible : le dessin officiel (logoUrl vide pour AcadeaLogo, qui affiche alors son dessin).
    return <><AcadeaLogo logoUrl={broken ? "" : logoUrl} label="Logo de l'application" className={`mx-auto w-full ${compact ? "mb-4 max-w-[170px] py-1" : "max-w-[190px] py-2 max-lg:[@media(max-height:600px)]:max-w-[150px] max-lg:[@media(max-height:600px)]:py-0 lg:max-w-[250px] lg:py-3"}`}>{null}</AcadeaLogo>{sloganLine}</>;
  }

  return (
    <>
    <div
      className={`mx-auto flex w-full items-center justify-center ${compact ? "mb-4" : ""} ${containerClass}`}
    >
      <AcadeaLogo logoUrl={logoUrl} label="Logo de l'application" className={`w-full ${compact ? "max-w-[170px]" : "max-w-[190px] lg:max-w-[250px]"}`}>
      <img
        src={logoSource}
        alt="Logo de l'application"
        className={`h-auto w-auto max-w-full object-contain${shadow ? " drop-shadow-[0_14px_28px_rgba(15,23,42,0.10)]" : " brightness-[1.02]"} ${imageClass}`}
        decoding="async"
        onError={() => setBroken(true)}
        onLoad={(event) => {
          const image = event.currentTarget;
          const width = image.naturalWidth || image.width;
          const height = image.naturalHeight || image.height;
          if (!width || !height) return;
          const ratio = width / height;
          setLogoShape(ratio >= 1.45 ? "horizontal" : ratio <= 0.72 ? "vertical" : "balanced");
        }}
      />
      </AcadeaLogo>
    </div>
    {sloganLine}
    </>
  );
}
