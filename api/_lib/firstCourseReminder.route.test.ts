// Le rappel du premier cours ne se lance que par le programme de Google : ni un compte de l'école, ni une autre action.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ verify: vi.fn(), remind: vi.fn(), money: vi.fn() }));
vi.mock("./firebaseAdmin.js", () => ({ initAdmin: () => ({ auth: {}, db: {} }) }));
vi.mock("./maintenanceAuth.js", () => ({ verifyMaintenanceCaller: mocks.verify }));
vi.mock("./firstCourseReminder.js", () => ({ runFirstCourseReminders: mocks.remind }));
vi.mock("./feeAllocationMaintenance.js", () => ({ runAllocationMaintenance: mocks.money, runAllocationNightlyCheck: mocks.money }));
import handler from "../manage-financial-transaction.js";

async function call(action: string, extra?: unknown) {
  const res = { statusCode: 0, body: "", setHeader: vi.fn(), end(text: string) { this.body = text; } };
  await handler({ method: "POST", headers: { authorization: "Bearer jeton", "x-acadea-maintenance": "1" }, body: { action, ...(extra === undefined ? {} : { extra }) } } as never, res as never);
  return res;
}
describe("programme de 10 minutes, côté serveur", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.remind.mockResolvedValue({ schools: 1, sent: 2, failed: 0 }); });
  it("lance le rappel seul, sans toucher à la répartition des frais", async () => {
    const res = await call("first-course-reminders");
    expect([res.statusCode, JSON.parse(res.body)]).toEqual([200, { schools: 1, sent: 2, failed: 0 }]);
    expect(mocks.money).not.toHaveBeenCalled();
  });
  it("passage ajouté ou non : dit au rappel ; ancien programme, ou autre valeur : rien n'est dit", async () => {
    await call("first-course-reminders", true); await call("first-course-reminders", false); await call("first-course-reminders"); await call("first-course-reminders", "oui");
    expect(mocks.remind.mock.calls.map(([input]) => input.extra)).toEqual([true, false, undefined, undefined]);
  });
  it("refuse tout autre appelant et toute autre action", async () => {
    expect((await call("autre")).statusCode).toBe(400);
    mocks.verify.mockRejectedValueOnce(Object.assign(new Error("refus"), { statusCode: 403 }));
    expect((await call("first-course-reminders")).statusCode).not.toBe(200);
    expect(mocks.remind).not.toHaveBeenCalled();
  });
});
