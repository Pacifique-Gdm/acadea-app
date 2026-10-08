import { describe, expect, it } from "vitest";
import { assertSafeE2EEnvironment } from "./support/environment";
import { uniqueTestId } from "./support/test-data";

describe("garde-fou E2E", () => {
  it("autorise uniquement Staging", () => {
    expect(assertSafeE2EEnvironment({ ACADEA_E2E_BASE_URL: "https://acadea-staging.vercel.app", VITE_FIREBASE_PROJECT_ID: "acadea-staging" })).toEqual({
      baseUrl: "https://acadea-staging.vercel.app",
      firebaseProjectId: "acadea-staging",
    });
  });

  it("refuse explicitement Production", () => {
    expect(() => assertSafeE2EEnvironment({ ACADEA_E2E_BASE_URL: "https://acadea-production.vercel.app", VITE_FIREBASE_PROJECT_ID: "acadea-production" })).toThrow(/Production/);
  });

  it("autorise uniquement le Preview Bibliothèque épinglé avec son SHA et son bypass", () => {
    const preview = "https://acadea-staging-4hujbwft8-pacifique-gdms-projects.vercel.app";
    const safe = {
      ACADEA_E2E_BASE_URL: preview,
      VITE_FIREBASE_PROJECT_ID: "acadea-staging",
      ACADEA_E2E_EXPECTED_SHA: "525460f80604abe09f41eeed33a2ec3b196cb654",
      VERCEL_AUTOMATION_BYPASS_SECRET: "fixture-not-a-secret",
    };
    expect(assertSafeE2EEnvironment(safe).baseUrl).toBe(preview);
    expect(assertSafeE2EEnvironment({ ...safe, ACADEA_E2E_EXPECTED_SHA: "a".repeat(40) }).baseUrl).toBe(preview);
    expect(() => assertSafeE2EEnvironment({ ...safe, ACADEA_E2E_EXPECTED_SHA: "wrong" })).toThrow(/non autorisée/);
    expect(() => assertSafeE2EEnvironment({ ...safe, VERCEL_AUTOMATION_BYPASS_SECRET: "" })).toThrow(/non autorisée/);
    expect(() => assertSafeE2EEnvironment({ ...safe, ACADEA_E2E_BASE_URL: "https://acadea-staging-other.vercel.app" })).toThrow(/non autorisée/);
    expect(() => assertSafeE2EEnvironment({ ...safe, ACADEA_E2E_BASE_URL: `${preview}/login` })).toThrow(/non autorisée/);
    expect(() => assertSafeE2EEnvironment({ ...safe, VITE_FIREBASE_PROJECT_ID: "acadea-production" })).toThrow(/Production/);
  });

  it("préfixe toutes les données créées", () => {
    expect(uniqueTestId("school-a")).toMatch(/^e2e-\d+-[a-f0-9]{8}-school-a$/);
  });
});
