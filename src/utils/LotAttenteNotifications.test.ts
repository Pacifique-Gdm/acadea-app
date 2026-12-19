// 6/12/2026 — petit lot d'affichage : attente au lieu d'un faux « 0 » (Coordination), espace dans le PDF, bandeau des notifications sur ordinateur.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dashboardPdfTransactionChart } from "./dashboardPdf";
import { ANDROID_BLOCKED_STEPS, COMPUTER_BLOCKED_STEPS, detectPushDevice, isComputerDevice } from "./pushPrompt";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");

describe("Coordination : attente tant que les écoles et les chiffres ne sont pas arrivés", () => {
  it("l'Accueil reste en attente tant que la liste des écoles n'est pas reçue", () => {
    const portal = read("../modules/coordination/CoordinationPortal.tsx");
    expect(portal).toContain("const [schoolsReady, setSchoolsReady] = useState(false);");
    expect(portal).toContain("setSchoolsReady(chunks.length === 0);");
    expect(portal).toContain("setSchoolsReady(true);");
    expect(portal).toContain("loading={!schoolsReady || supervisionLoading || loadedSupervisionScope !== supervisionScope}");
  });

  it("le tableau « Élèves par classe » montre une attente au premier chargement, pas des totaux à 0", () => {
    const dashboard = read("../modules/coordination/CoordinationDashboard.tsx");
    expect(dashboard).toContain('{firstLoad ? <BlockSkeleton className="mt-3 h-24" label="Chargement des élèves par classe…" /> : <div className="mt-3 overflow-x-auto">');
  });
});

describe("PDF de l'Accueil : la phrase « Sur 100 … » ne touche plus le tableau des jours", () => {
  it("espace sous le bloc « Il reste »", () => {
    const html = dashboardPdfTransactionChart([{ date: "2026-12-06", label: "06/12", payments: 100, expenses: 20 }], "USD", "Aujourd'hui");
    expect(html).toContain('<div style="text-align:center;margin:8px 0 18px">');
    expect(html.indexOf("margin:8px 0 18px")).toBeLessThan(html.indexOf("Solde du jour"));
  });
});

describe("bandeau des notifications : ordinateur ou téléphone", () => {
  const windows = detectPushDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36", false);
  const android = detectPushDevice("Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", false);
  const iphone = detectPushDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148", true);

  it("un ordinateur n'est ni un iPhone ni un Android", () => {
    expect(isComputerDevice(windows)).toBe(true);
    expect(isComputerDevice(android)).toBe(false);
    expect(isComputerDevice(iphone)).toBe(false);
  });

  it("sur ordinateur : « sur cet ordinateur » et les étapes du cadenas ; sur téléphone : rien ne change", () => {
    expect(COMPUTER_BLOCKED_STEPS[0]).toContain("cadenas");
    expect(COMPUTER_BLOCKED_STEPS.join(" ")).not.toMatch(/touchez|téléphone|trois points/);
    expect(ANDROID_BLOCKED_STEPS[0]).toBe("Ouvrez Chrome, touchez les trois points en haut à droite, puis « Paramètres ».");
    const prompt = read("../components/notifications/PushNotificationPrompt.tsx");
    expect(prompt).toContain('if (status === "blocked" && isComputerDevice(device)) return <Steps title="Les notifications sont bloquées sur cet ordinateur. Pour les réactiver :" steps={COMPUTER_BLOCKED_STEPS} />;');
    expect(prompt).toContain('if (status === "blocked") return <Steps title="Les notifications sont bloquées sur ce téléphone. Pour les réactiver :" steps={device.ios ? IOS_BLOCKED_STEPS : ANDROID_BLOCKED_STEPS} />;');
    expect(prompt).toContain('(isComputerDevice(device) ? "Bloquées dans les réglages du navigateur" : "Bloquées dans les réglages du téléphone")');
  });
});
