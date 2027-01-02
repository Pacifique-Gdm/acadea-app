// Paie, rapport financier et courrier (oui de Pacifique, 02/01/2027) : la date se tape « jj/mm/aaaa », mais ce qui est
// enregistré ou demandé reste « aaaa-mm-jj », identique à avant ; une date incomplète n'enregistre rien.
// Les vrais écrans et le vrai champ de date, de la frappe jusqu'à l'envoi ; seuls le serveur et la base sont remplacés.
import { isValidElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Payment, School, SchoolYear, Student } from "../types";

type Store = { slots: unknown[]; at: number; effects: (() => void)[] };
const react = vi.hoisted(() => ({ store: { slots: [], at: 0, effects: [] } as Store }));
vi.mock("react", async (original) => {
  const slot = <T,>(first: () => T) => { const { store } = react, at = store.at++; if (!(at in store.slots)) store.slots[at] = first(); return { store, at, value: store.slots[at] as T }; };
  const memo = <T,>(make: () => T, deps?: unknown[]) => {
    const { store, at, value } = slot<{ deps?: unknown[]; result?: T } | null>(() => null);
    if (value && deps && value.deps?.every((item, index) => Object.is(item, deps[index]))) return value.result as T;
    const result = make(); store.slots[at] = { deps, result }; return result;
  };
  const effect = (run: () => unknown, deps?: unknown[]) => { const { store } = react; memo(() => { store.effects.push(() => void run()); return 0; }, deps); };
  return { ...await original<typeof import("react")>(), useMemo: memo, useCallback: (run: unknown, deps?: unknown[]) => memo(() => run, deps), useEffect: effect, useLayoutEffect: effect, useId: () => "id",
    useRef: (initial: unknown) => slot(() => ({ current: initial })).value,
    useState: (initial: unknown) => { const { store, at, value } = slot(() => typeof initial === "function" ? initial() : initial); return [value, (next: unknown) => { store.slots[at] = typeof next === "function" ? next(store.slots[at]) : next; }]; } };
});
const server = vi.hoisted(() => ({ money: vi.fn(), correspondence: vi.fn(), pdf: vi.fn() }));
vi.mock("../firebase", () => ({ auth: undefined, db: undefined, storage: undefined }));
vi.mock("../services/serverRequest", () => ({ postFinancial: server.money }));
vi.mock("../services/feeAllocation", async (original) => ({ ...await original<typeof import("../services/feeAllocation")>(), allocationRequest: async () => ({ required: false, rubrics: [] }) }));
vi.mock("../services/secretaryCorrespondence", async (original) => ({ ...await original<typeof import("../services/secretaryCorrespondence")>(), createCorrespondence: server.correspondence }));
vi.mock("../services/adSuppression", () => ({ useAdSuppression: () => undefined }));
vi.mock("../services/reportClassContext", () => ({ loadReportClassContext: async () => undefined }));
vi.mock("../hooks/useResolvedExpenseCurrencies", () => ({ useResolvedExpenseCurrencies: (rows: unknown) => rows }));
vi.mock("../hooks/useSmallPhone", async (original) => ({ ...await original<typeof import("../hooks/useSmallPhone")>(), usePhone: () => false }));
vi.mock("../hooks/useLoadRetry", () => ({ useLoadRetry: () => ({ token: 0, retry: () => undefined }) }));
vi.mock("./reportPdf", () => ({ exportReportPdf: server.pdf }));

import { PersonnelPaymentForm } from "../components/personnel/PersonnelPaymentForm";
import { FrenchDateField } from "../components/ui/FrenchDateField";
import { PdfButton } from "../components/ui/PdfButton";
import { MoneyInput } from "../components/ui";
import { ReportsModule } from "../modules/reports/ReportsModule";
import { SecretaryCorrespondenceModule } from "../modules/secretary/SecretaryCorrespondenceModule";

type Item = { type: unknown; props: Record<string, unknown> & { children?: ReactNode } };
const walk = (node: ReactNode): Item[] => Array.isArray(node) ? node.flatMap(walk) : isValidElement<Item["props"]>(node) ? [node as Item, ...walk(node.props.children)] : [];
const text = (node: ReactNode): string => Array.isArray(node) ? node.map(text).join("") : isValidElement<Item["props"]>(node) ? text(node.props.children) : typeof node === "string" ? node : "";

/** Un écran affiché, puis réaffiché après chaque geste, avec ses champs de date. */
function open(screen: () => ReactNode) {
  const main: Store = { slots: [], at: 0, effects: [] }, dates = [0, 1].map((): Store => ({ slots: [], at: 0, effects: [] }));
  const draw = (store: Store, render: () => ReactNode) => { react.store = store; store.at = 0; const tree = render(); store.effects.splice(0).forEach((run) => run()); return walk(tree); };
  const items = () => { draw(main, screen); return draw(main, screen); };
  const field = (rank: number) => { const props = items().filter((item) => item.type === FrenchDateField)[rank]!.props; const render = () => FrenchDateField(props as Parameters<typeof FrenchDateField>[0]); draw(dates[rank]!, render); return draw(dates[rank]!, render).find((item) => item.type === "input")!.props; };
  return { items, shown: (rank = 0) => field(rank).value,
    type: (value: string, rank = 0) => (field(rank).onChange as (event: unknown) => void)({ target: { value, selectionStart: value.length } }),
    leave: (rank = 0) => (field(rank).onBlur as () => void)(),
    change: (find: (item: Item) => boolean, value: string) => (items().find(find)!.props.onChange as (event: unknown) => void)({ target: { value } }),
    submit: async () => { (items().find((item) => item.type === "form")!.props.onSubmit as (event: unknown) => void)({ preventDefault: () => undefined }); await rest(); } };
}
const rest = async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); };
const school = { id: "s", name: "École fictive", currency: "USD", status: "active" } as School;
const year = { id: "y", schoolId: "s", name: "2026-2027", status: "active", startsAt: "2026-09-01", endsAt: "2027-07-31", currency: "USD" } as SchoolYear;

beforeEach(() => {
  vi.clearAllMocks();
  server.money.mockImplementation(async (body: { action: string }) => ({ response: { ok: true, status: 200 }, payload: {
    "list-payroll-personnel": { personnel: [{ id: "p", name: "Mbuyi Jeanne", jobTitle: "teacher", hasAccount: true }] }, "list-payroll-advances": { advances: [] },
    "list-payroll-cash-balance": { schoolId: "s", schoolYearId: "y", currency: "USD", availableCents: 90_000, receivedCents: 90_000, spentCents: 0 }, "create-personnel-payment": { payment: { id: "paie", reference: "P-1" } } }[body.action] }));
  server.correspondence.mockImplementation(async ({ input }: { input: object }) => ({ id: "c", referenceNumber: "COR-1", ...input }));
  server.pdf.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllGlobals());

describe("date tapée « jj/mm/aaaa », date enregistrée « aaaa-mm-jj »", () => {
  const paid = () => server.money.mock.calls.map(([body]) => body as Record<string, unknown>).filter((body) => body.action === "create-personnel-payment");
  async function payroll() {
    const screen = open(() => PersonnelPaymentForm({ school, year }));
    screen.items(); await rest();
    screen.change((item) => item.type === "select" && text(item.props.children).startsWith("Choisir un personnel"), "p");
    (screen.items().find((item) => item.type === MoneyInput)!.props.onChange as (value: string) => void)("125.50");
    screen.items(); await rest();
    return screen;
  }
  it("paie : le serveur reçoit exactement la même demande qu'avant", async () => {
    const screen = await payroll(), now = new Date();
    screen.type("08122026");
    expect(screen.shown()).toBe("08/12/2026");
    await screen.submit();
    expect(paid()).toEqual([{ action: "create-personnel-payment", schoolYearId: "y", beneficiaryId: "p", kind: "salary", periodMonth: now.getMonth() + 1, periodYear: now.getFullYear(), paidAt: "2026-12-08", amount: 125.5,
      recoveries: [], deduction: 0, deductionReason: "", cnss: 0, tax: 0, description: "", clientRequestId: expect.any(String) }]);
  });
  it("paie : sans toucher à la date, celle du jour part comme avant", async () => {
    const screen = await payroll(), now = new Date(), two = (value: number) => String(value).padStart(2, "0");
    await screen.submit();
    expect(paid().map((body) => body.paidAt)).toEqual([`${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`]);
  });
  it.each(["0812202", "0812", "31022027", ""])("paie : avec « %s », aucun paiement ne part", async (typed) => {
    const screen = await payroll();
    screen.type(typed); await screen.submit();
    expect(paid()).toEqual([]);
    // Le refus vient bien de la date : complétée, le même paiement part.
    screen.type("08122026"); await screen.submit();
    expect(paid().map((body) => body.paidAt)).toEqual(["2026-12-08"]);
  });

  const student = { id: "e", schoolId: "s", schoolYearId: "y", nom: "ALPHA", postnom: "", prenom: "Aline", className: "4ème Primaire" } as Student;
  const payments = ["2026-12-07", "2026-12-08", "2026-12-09"].map((paidAt) => ({ id: paidAt, schoolId: "s", schoolYearId: "y", studentId: "e", feeTypeId: "f", feeName: "Minerval", amount: 10, currency: "USD", paidAt, cashierName: "Caissier" })) as Payment[];
  /** Ce que le PDF demande : les deux dates, puis les paiements comptés. */
  async function asked(screen: ReturnType<typeof open>) {
    (screen.items().find((item) => item.type === PdfButton)!.props.onClick as () => void)(); await rest();
    const call = server.pdf.mock.calls.at(-1)!;
    return [call[2], call[3], (call[9] as Payment[]).map((payment) => payment.id)];
  }
  it("rapport financier : mêmes dates demandées, mêmes paiements comptés ; une date incomplète ne change rien", async () => {
    const screen = open(() => ReportsModule({ yearData: { students: [student], parents: [], feeTypes: [], payments, expenses: [], cashInflows: [] }, school, year }));
    screen.type("07122026", 0); screen.type("08122026", 1);
    expect(await asked(screen)).toEqual(["2026-12-07", "2026-12-08", ["2026-12-07", "2026-12-08"]]);
    for (const typed of ["0812202", "31022026"]) {
      screen.type(typed, 0);
      expect(await asked(screen)).toEqual(["2026-12-07", "2026-12-08", ["2026-12-07", "2026-12-08"]]);
      screen.leave(0);
      expect(screen.shown(0)).toBe("07/12/2026");
    }
    screen.type("08122026", 0);
    expect(await asked(screen)).toEqual(["2026-12-08", "2026-12-08", ["2026-12-08"]]);
  });

  it("courrier entrant : même date enregistrée ; une date incomplète n'enregistre rien", async () => {
    vi.stubGlobal("window", { setTimeout: () => 0, clearTimeout: () => undefined });
    const user = { id: "u", name: "Test", role: "secretary", schoolId: "s", status: "active" } as AppUser;
    const screen = open(() => SecretaryCorrespondenceModule({ user, school, year }));
    (screen.items().find((item) => item.type === "button" && text(item.props.children).includes("Nouveau courrier"))!.props.onClick as () => void)();
    screen.change((item) => item.type === "select" && text(item.props.children).startsWith("Sélectionner le type"), "incoming");
    for (const name of ["Objet", "Expéditeur", "Destinataire"]) screen.change((item) => item.props.placeholder === name, `${name} fictif`);
    screen.type("0812202"); await screen.submit();
    expect(server.correspondence).not.toHaveBeenCalled();
    screen.type("08122026"); await screen.submit();
    expect(server.correspondence.mock.calls.map(([call]) => call.input)).toMatchObject([{ direction: "incoming", date: "2026-12-08", subject: "Objet fictif", sender: "Expéditeur fictif", recipient: "Destinataire fictif" }]);
  });
});
