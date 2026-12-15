// 14/12/2026 : « Mot de passe changé » s'affichait alors que l'historique n'était jamais écrit.
// Firebase annule tout jeton dont l'heure de CONNEXION est plus ancienne que la seconde du changement. Si la
// vérification de l'ancien mot de passe et le changement tombaient sur deux secondes différentes, même un jeton « neuf »
// gardait l'ancienne heure de connexion : le serveur refusait la trace (et tout autre appel) jusqu'à la reconnexion.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Même règle que Firebase : heure de connexion du jeton (secondes) comparée à la seconde du dernier changement. */
function fakeFirebase({ msBetweenCheckAndChange, secondSignInFails = false }: { msBetweenCheckAndChange: number; secondSignInFails?: boolean }) {
  const state = { now: 1_800_000_000_900, password: "ancien-1", lastLoginAt: 0, validSince: 0, recorded: 0, signIns: 0 };
  const user = { email: "caissier@example.invalid" };
  const seconds = (ms: number) => Math.floor(ms / 1000);
  const authModule = {
    EmailAuthProvider: { credential: (email: string, password: string) => ({ email, password }) },
    reauthenticateWithCredential: vi.fn(async (_user: unknown, credential: { password: string }) => {
      state.signIns += 1;
      if (secondSignInFails && state.signIns > 1) throw Object.assign(new Error("réseau"), { code: "auth/network-request-failed" });
      if (credential.password !== state.password) throw Object.assign(new Error("refus"), { code: "auth/wrong-password" });
      state.lastLoginAt = state.now;
    }),
    updatePassword: vi.fn(async (_user: unknown, next: string) => {
      state.now += msBetweenCheckAndChange;
      state.password = next;
      state.validSince = seconds(state.now);
    }),
    getIdToken: vi.fn(async () => `connexion-${seconds(state.lastLoginAt)}`),
  };
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const signedInAt = Number(String((init.headers as Record<string, string>).Authorization).split("connexion-")[1]);
    const accepted = signedInAt >= state.validSince;
    if (accepted) state.recorded += 1;
    return new Response(JSON.stringify(accepted ? { recorded: true } : { error: "Session invalide ou expirée." }), { status: accepted ? 200 : 401 });
  });
  return { state, user, authModule, fetchMock };
}

async function change(fake: ReturnType<typeof fakeFirebase>, current = "ancien-1") {
  vi.doMock("../firebase", () => ({ auth: { currentUser: fake.user } }));
  vi.doMock("firebase/auth", () => fake.authModule);
  vi.doMock("./auth", () => ({ getCurrentFirebaseIdToken: async () => "ancien-jeton" }));
  vi.stubGlobal("fetch", fake.fetchMock);
  const { changeOwnPassword } = await import("./userAccounts");
  const result = changeOwnPassword(current, "nouveau-1").then(() => null, (error: Error) => error.message);
  await vi.advanceTimersByTimeAsync(5_000);
  return result;
}

describe("changer son mot de passe : l'historique est toujours écrit", () => {
  beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.doUnmock("../firebase"); vi.doUnmock("firebase/auth"); vi.doUnmock("./auth"); });

  it.each([0, 200, 2_500])("écrit une seule trace quand %i ms séparent la vérification et le changement", async (msBetweenCheckAndChange) => {
    const fake = fakeFirebase({ msBetweenCheckAndChange });
    expect(await change(fake)).toBeNull();
    expect(fake.state.password).toBe("nouveau-1");
    expect(fake.state.recorded).toBe(1);
  });

  it("le mot de passe reste annoncé comme changé si la reconnexion échoue", async () => {
    const fake = fakeFirebase({ msBetweenCheckAndChange: 0, secondSignInFails: true });
    expect(await change(fake)).toBeNull();
    expect(fake.state.password).toBe("nouveau-1");
  });

  it("ancien mot de passe faux : rien n'est changé, aucune trace", async () => {
    const fake = fakeFirebase({ msBetweenCheckAndChange: 0 });
    expect(await change(fake, "faux")).toBe("Le mot de passe actuel est faux.");
    expect(fake.state.password).toBe("ancien-1");
    expect(fake.fetchMock).not.toHaveBeenCalled();
  });
});
