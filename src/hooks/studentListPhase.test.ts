import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RETRY_DELAYS_MS, nextRetryDelay } from "../services/requestFailure";
import { studentListPhase } from "./useStudentPage";

// 30/12/2026 (Pacifique) : « Affiche l'un OU l'autre : pendant l'essai, le chargement ; après l'échec, seulement l'erreur. »
const lire = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const ecran = lire("src/modules/students/StudentsModule.tsx");
const lecture = lire("src/hooks/useStudentPage.ts");

describe("page Élèves : le chargement ou l'erreur, jamais les deux", () => {
  it("un seul état, dans tous les cas possibles", () => {
    for (const loading of [true, false]) {
      expect(studentListPhase({ loading, error: "échec", retrying: false })).toBe("error");
      expect(studentListPhase({ loading, error: "échec", retrying: true })).toBe("retrying");
      expect(studentListPhase({ loading, error: "", retrying: true })).toBe("retrying");
      expect(studentListPhase({ loading, error: "", retrying: false })).toBe(loading ? "loading" : "ready");
    }
  });

  it("chaque message de l'écran dépend de cet état unique, avec un espace dessous", () => {
    expect(ecran).toMatch(/\{studentPage\.phase === "error" && <div className="mb-3" [^>]*><LoadErrorCard /);
    expect(ecran).toMatch(/\{studentPage\.phase === "retrying" && <div className="mb-3" [^>]*><StatusLoading label="Connexion lente, nouvel essai en cours…"/);
    expect(ecran.match(/<LoadingSkeleton label="Chargement des élèves…"/g)).toHaveLength(1);
    expect(ecran).toContain('{studentPage.loading && students.length === 0 && <LoadingSkeleton label="Chargement des élèves…"');
    expect(ecran).not.toContain("{studentPage.error &&");
    // « loading » rendu à l'écran : jamais vrai pendant une erreur ou un nouvel essai.
    expect(lecture).toContain('loading: phase === "loading", error, phase,');
  });

  it("« nouvel essai » seulement s'il est vraiment programmé : trois au plus, jamais pour un refus de droit", () => {
    expect(RETRY_DELAYS_MS).toHaveLength(3);
    expect(nextRetryDelay("network", 0)).toBe(3_000);
    expect(nextRetryDelay("network", 3)).toBeNull();
    expect(nextRetryDelay("permission", 0)).toBeNull();
    expect(lecture).toContain("setCountRetrying(scheduleCountRetry(kind));");
    expect(lecture).toContain("setPageRetrying(schedulePageRetry(kind));");
  });
});
