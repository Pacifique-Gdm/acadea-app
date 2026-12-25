import type { Page } from "@playwright/test";

export function parcourirRangees(p: {
  page: Page; key: string; budget: number; sortie: string; captures: string; version: string; outils: string; accueil: string;
  connexion: () => Promise<void>; erreur: (error: unknown) => string;
  suite?: string; onglets?: string; foreign?: string[]; photos?: Set<string>; noms?: { name: string; coordName: string }; coupees?: Record<string, number>; apercu?: boolean; photosEnPlus?: boolean; mesure?: "rangees" | "espace";
}): Promise<{ vues: number; touches: number; notes: number; erreur: string }>;
