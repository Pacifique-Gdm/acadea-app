import { describe, expect, it } from "vitest";
import { Settings } from "lucide-react";
import { menuSummaryLabel, menuToolCountLabel, menuToolMatches, type MenuFamily } from "./MenuFamilies";
import { userInitials } from "../../utils/userInitials";

const tool = (title: string, description: string, keywords?: string) => ({ key: title, title, description, keywords, icon: Settings });
const families: MenuFamily[] = [
  { id: "argent", title: "Argent", subtitle: "", icon: Settings, colorClass: "bg-mint", tools: [tool("Types de frais", "Montants et catégories de frais scolaires."), tool("Répartition des frais", "Parts des frais par rubrique."), tool("Rapport financier", "Synthèse."), tool("Cas sociaux et prises en charge", "Décisions.")] },
  { id: "moi", title: "Mon espace", subtitle: "", icon: Settings, colorClass: "bg-slate-500", tools: [tool("Changer mon mot de passe", "Mot de passe actuel, puis le nouveau deux fois.", "mot de passe password"), tool("Apparence", "Clair, sombre ou automatique.")] },
];

describe("Menu rangé par familles (9/12/2026)", () => {
  it("cherche sans tenir compte des accents ni des majuscules", () => {
    expect(menuToolMatches(families[0].tools[1], "repartition")).toBe(true);
    expect(menuToolMatches(families[0].tools[0], "FRAIS")).toBe(true);
    expect(menuToolMatches(families[0].tools[2], "frais")).toBe(false);
  });
  it("trouve « Changer mon mot de passe » avec « mot de passe » et « passe »", () => {
    expect(menuToolMatches(families[1].tools[0], "mot de passe")).toBe(true);
    expect(menuToolMatches(families[1].tools[0], "passe")).toBe(true);
    expect(menuToolMatches(families[1].tools[0], "  Mot   de PASSE ")).toBe(true);
  });
  it("affiche le nombre d'outils et le résumé en haut", () => {
    expect(menuToolCountLabel(1)).toBe("1 outil");
    expect(menuToolCountLabel(4)).toBe("4 outils");
    expect(menuSummaryLabel(families, "")).toBe("6 outils dans 2 familles");
    expect(menuSummaryLabel(families, "frais")).toBe("2 outils trouvés pour « frais »");
    expect(menuSummaryLabel(families, "zzz")).toBe("");
  });
});

describe("initiales de la personne connectée", () => {
  it("donne « MK » pour Marie KABILA, et jamais « A » quand il y a un nom", () => {
    expect(userInitials("Marie KABILA")).toBe("MK");
    expect(userInitials("  jean pierre  mukendi ")).toBe("JM");
    expect(userInitials("Élodie")).toBe("É");
    expect(userInitials("")).toBe("A");
    expect(userInitials(undefined)).toBe("A");
  });
});
