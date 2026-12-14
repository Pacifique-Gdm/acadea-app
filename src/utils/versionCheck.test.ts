import { describe, expect, it, vi } from "vitest";
import { createVersionCheck } from "./versionCheck";

function setup() {
  const site = { version: "v1" as string | null, online: true };
  const readVersion = vi.fn(async () => {
    if (site.version === null) throw new TypeError("Failed to fetch");
    return site.version;
  });
  return { site, readVersion, check: createVersionCheck({ currentVersion: "v1", readVersion, isOnline: () => site.online }) };
}

describe("version ouverte sur l'appareil", () => {
  it("prévient après trois échecs de suite, pas après une seule coupure", async () => {
    const { site, check } = setup();
    site.version = null;
    await check.check();
    await check.check();
    expect(check.getState().status).toBe("unknown");
    expect(check.needsQuickRecheck()).toBe(true);
    await check.check();
    expect(check.getState().status).toBe("unverifiable");
    expect(check.needsQuickRecheck()).toBe(false);
  });

  it("un succès entre deux échecs remet le compte à zéro, et efface le message", async () => {
    const { site, check } = setup();
    for (const version of [null, null, "v1", null, null]) { site.version = version; await check.check(); }
    expect(check.getState().status).toBe("current");
    site.version = null;
    await check.check();
    expect(check.getState().status).toBe("unverifiable");
    site.version = "v1";
    await check.check();
    expect(check.getState().status).toBe("current");
  });

  it("version dépassée : signalée, et toujours dépassée si le site ne répond plus ensuite", async () => {
    const { site, check } = setup();
    site.version = "v2";
    await check.check();
    expect(check.getState()).toEqual({ status: "outdated", version: "v2" });
    site.version = null;
    for (let count = 0; count < 4; count += 1) await check.check();
    expect(check.getState().status).toBe("outdated");
  });

  it("le message masqué ne revient pas à chaque échec : l'état ne change qu'une fois", async () => {
    const { site, check } = setup();
    const changed = vi.fn();
    check.subscribe(changed);
    site.version = null;
    for (let count = 0; count < 6; count += 1) await check.check();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("sans Internet, ne compte rien : le mode hors connexion a ses propres messages", async () => {
    const { site, check, readVersion } = setup();
    site.online = false;
    for (let count = 0; count < 5; count += 1) await check.check();
    expect(readVersion).not.toHaveBeenCalled();
    expect(check.getState().status).toBe("unknown");
  });

  it("nouvelle version trouvée par le navigateur : reste signalée", async () => {
    const { check } = setup();
    check.markOutdated();
    await check.check();
    expect(check.getState().status).toBe("outdated");
  });
});
