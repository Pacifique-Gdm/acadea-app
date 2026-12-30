// F2 : les rappels des réunions ne se lancent que par le programme de Google, sans toucher à l'argent.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ verify: vi.fn(), rounds: vi.fn(), money: vi.fn() }));
vi.mock("./firebaseAdmin.js", () => ({ initAdmin: () => ({ auth: {}, db: {} }) }));
vi.mock("./maintenanceAuth.js", () => ({ verifyMaintenanceCaller: mocks.verify }));
vi.mock("./meetingReminders.js", () => ({ runMeetingReminders: mocks.rounds }));
vi.mock("./feeAllocationMaintenance.js", () => ({ runAllocationMaintenance: mocks.money, runAllocationNightlyCheck: mocks.money }));
import handler from "../manage-financial-transaction.js";

async function call() {
  const res = { statusCode: 0, body: "", setHeader: vi.fn(), end(text: string) { this.body = text; } };
  await handler({ method: "POST", headers: { authorization: "Bearer jeton", "x-acadea-maintenance": "1" }, body: { action: "staff-meeting-reminders" } } as never, res as never);
  return res;
}
describe("rappels des réunions, côté serveur", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.rounds.mockResolvedValue({ meetings: 1, sent: 2, failed: 0 }); });
  it("lance les rappels seuls", async () => {
    const res = await call();
    expect([res.statusCode, JSON.parse(res.body)]).toEqual([200, { meetings: 1, sent: 2, failed: 0 }]);
    expect(mocks.money).not.toHaveBeenCalled();
  });
  it("refuse tout autre appelant", async () => {
    mocks.verify.mockRejectedValueOnce(Object.assign(new Error("refus"), { statusCode: 403 }));
    expect((await call()).statusCode).not.toBe(200);
    expect(mocks.rounds).not.toHaveBeenCalled();
  });
});
