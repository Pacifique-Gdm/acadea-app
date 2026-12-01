import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { AppUser } from "../types";

// Lot lectures 2, étape 1 : l'état des notifications vient d'une écoute partagée, plus d'une lecture chaque minute.
type SnapshotHandler = (snapshot: { exists: () => boolean; data: () => Record<string, unknown> | undefined }) => void;
const firestoreMocks = vi.hoisted(() => ({
  deleteDoc: vi.fn(),
  doc: vi.fn((..._path: unknown[]) => ({ path: "token-document" })),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  onSnapshot: vi.fn(),
}));
const messagingMocks = vi.hoisted(() => ({
  deleteToken: vi.fn(),
  getMessaging: vi.fn(() => ({ name: "messaging" })),
  getToken: vi.fn(),
  isSupported: vi.fn(),
  onMessage: vi.fn(),
}));
const pwaMocks = vi.hoisted(() => ({ getServiceWorkerRegistration: vi.fn() }));

vi.mock("@firebase/firestore", () => firestoreMocks);
vi.mock("firebase/messaging", () => messagingMocks);
vi.mock("../firebase", () => ({ app: {}, auth: { currentUser: { uid: "parent-user" } }, db: {}, firebaseReady: true }));
vi.mock("../pwa", () => pwaMocks);

import { getPushNotificationStatus, getWatchedPushNotificationStatus, retainPushTokenWatch } from "./pushNotifications";

const parentUser: AppUser = {
  id: "parent-user",
  name: "Parent Test",
  email: "parent@example.test",
  role: "parent",
  schoolId: "school-a",
  activeSchoolYearId: "year-a",
  parentId: "parent-a",
  status: "active",
};

let permission: NotificationPermission;
let storage: Map<string, string>;
let handlers: SnapshotHandler[];
let unsubscribe: ReturnType<typeof vi.fn>;
const releases: Array<() => void> = [];

function installBrowserApis() {
  class TestNotification {
    static get permission() { return permission; }
    static requestPermission = vi.fn(async () => permission);
  }
  Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
  Object.defineProperty(globalThis, "Notification", { configurable: true, value: TestNotification });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { serviceWorker: {} } });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
}

function snapshot(data: Record<string, unknown> | undefined) {
  return { exists: () => data !== undefined, data: () => data };
}

function retain(onChange: () => void = () => undefined) {
  const release = retainPushTokenWatch(parentUser.id, onChange);
  releases.push(release);
  return release;
}

beforeEach(() => {
  releases.splice(0).forEach((release) => release());
  vi.clearAllMocks();
  vi.stubEnv("VITE_FIREBASE_VAPID_KEY", "test-vapid-key");
  permission = "granted";
  storage = new Map([["acadea:push-device-id", "device-existing"]]);
  installBrowserApis();
  handlers = [];
  unsubscribe = vi.fn();
  firestoreMocks.onSnapshot.mockImplementation((_ref: unknown, onNext: SnapshotHandler) => { handlers.push(onNext); return unsubscribe; });
  firestoreMocks.getDoc.mockResolvedValue(snapshot({ active: true, token: "current-token" }));
  messagingMocks.isSupported.mockResolvedValue(true);
  messagingMocks.getToken.mockResolvedValue("current-token");
  pwaMocks.getServiceWorkerRegistration.mockResolvedValue({ scope: "/" });
});

describe("lot lectures 2 — notifications : une écoute au lieu d'une lecture chaque minute", () => {
  it("la vérification de chaque minute ne lit plus la base après la première réponse de l'écoute", async () => {
    retain();
    const first = getWatchedPushNotificationStatus(parentUser);
    await vi.waitFor(() => expect(handlers).toHaveLength(1));
    handlers[0](snapshot({ active: true, token: "current-token" }));
    await expect(first).resolves.toBe("enabled");
    for (let minute = 0; minute < 10; minute += 1) await expect(getWatchedPushNotificationStatus(parentUser)).resolves.toBe("enabled");
    expect(firestoreMocks.getDoc).not.toHaveBeenCalled();
    expect(firestoreMocks.onSnapshot).toHaveBeenCalledTimes(1);
    expect(firestoreMocks.doc).toHaveBeenCalledWith(expect.anything(), "users", "parent-user", "pushTokens", "device-existing");
  });

  it("le bandeau et le Menu ouverts ensemble n'ouvrent qu'une seule écoute, fermée quand les deux sont partis", async () => {
    const releaseBanner = retain();
    const releaseMenu = retain();
    const banner = getWatchedPushNotificationStatus(parentUser);
    await vi.waitFor(() => expect(handlers).toHaveLength(1));
    handlers[0](snapshot({ active: true, token: "current-token" }));
    await expect(banner).resolves.toBe("enabled");
    await expect(getWatchedPushNotificationStatus(parentUser)).resolves.toBe("enabled");
    expect(firestoreMocks.getDoc).not.toHaveBeenCalled();
    expect(firestoreMocks.onSnapshot).toHaveBeenCalledTimes(1);
    releaseBanner();
    expect(unsubscribe).not.toHaveBeenCalled();
    releaseMenu();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("un document retiré par le serveur fait revenir le bandeau sans attendre la minute suivante", async () => {
    const onChange = vi.fn();
    retain(onChange);
    const first = getWatchedPushNotificationStatus(parentUser);
    await vi.waitFor(() => expect(handlers).toHaveLength(1));
    handlers[0](snapshot({ active: true, token: "current-token" }));
    await expect(first).resolves.toBe("enabled");
    onChange.mockClear();
    handlers[0](snapshot(undefined));
    expect(onChange).toHaveBeenCalledTimes(1);
    await expect(getWatchedPushNotificationStatus(parentUser)).resolves.toBe("available");
    expect(firestoreMocks.getDoc).not.toHaveBeenCalled();
  });

  it("le calcul à partir de l'écoute donne le même état que la lecture directe dans les 7 cas", async () => {
    const cases: Array<{ name: string; setup: () => void; stored?: Record<string, unknown>; user?: AppUser }> = [
      { name: "incompatible", setup: () => { Reflect.deleteProperty(globalThis, "Notification"); } },
      { name: "non configuré", setup: () => { vi.stubEnv("VITE_FIREBASE_VAPID_KEY", ""); } },
      { name: "bloqué", setup: () => { permission = "denied"; } },
      { name: "sans jeton", setup: () => { storage.delete("acadea:push-device-id"); } },
      { name: "jeton courant", setup: () => undefined, stored: { active: true, token: "current-token" } },
      { name: "jeton différent", setup: () => undefined, stored: { active: true, token: "ancien-token" } },
      { name: "non autorisé", setup: () => undefined, user: { ...parentUser, role: "cashier", status: "inactive" } },
    ];
    const expected = ["unsupported", "not_configured", "blocked", "available", "enabled", "available", "unauthorized"];
    for (const [index, testCase] of cases.entries()) {
      releases.splice(0).forEach((release) => release());
      vi.stubEnv("VITE_FIREBASE_VAPID_KEY", "test-vapid-key");
      permission = "granted";
      storage = new Map([["acadea:push-device-id", "device-existing"]]);
      installBrowserApis();
      handlers = [];
      testCase.setup();
      const stored = testCase.stored ?? { active: true, token: "current-token" };
      firestoreMocks.getDoc.mockResolvedValue(snapshot(stored));
      const user = testCase.user ?? parentUser;
      const direct = await getPushNotificationStatus(user);
      retain();
      const watched = getWatchedPushNotificationStatus(user);
      await new Promise((resolve) => setTimeout(resolve, 0));
      handlers.forEach((handler) => handler(snapshot(stored)));
      await expect(watched, testCase.name).resolves.toBe(direct);
      expect(direct, testCase.name).toBe(expected[index]);
    }
  });

  it("le bandeau et le Menu utilisent l'écoute partagée, plus la lecture directe", () => {
    const source = readFileSync(new URL("../components/notifications/PushNotificationPrompt.tsx", import.meta.url), "utf8");
    expect(source).toContain("retainPushTokenWatch(user.id");
    expect(source).toContain("getWatchedPushNotificationStatus(user)");
    expect(source).not.toContain("getPushNotificationStatus(user)");
  });
});
