// Lot 2 présence par empreintes : « Empreintes et Cartes » (maquettes P2a et P2b validées par Pacifique, 19/12/2026).
// - P2a « Élèves » : le Directeur de discipline, pour les élèves de SES sections seulement ;
// - P2b « Enseignants et personnel » : l'Administrateur et le Secrétaire, ensemble, pour tout le personnel.
// Le serveur choisit ce que chacun voit et vérifie chaque action (jamais une autre école, tout est tracé,
// une présence saisie à la main n'est jamais remplacée). Aucun écran ne lit la base directement.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { Check, Minus } from "lucide-react";
import {
  acceptBiometricPassageRequest, assignBiometricNumberRequest, countPastBiometricPassagesRequest, ignoreBiometricPassagesRequest, requestBiometricOverview,
  type BiometricDeskPerson, type BiometricOverview, type BiometricPassageRow,
} from "../../services/provisioning";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { ButtonLoading, StatusLoading } from "../../components/ui/ButtonLoading";
import { Notice } from "../../components/ui/Notice";
import { dateHourText, hourText } from "../../utils/schoolTime.js";
import {
  acceptedPassages, byTerminalNumber, dayLateAfter, firstPassagesOnly, searchText, lastPassageText, dayText, dayUnknown, driftText, functionGroup, groupUnknownNumbers, newestFirst, passageClock, passageRoleLabel, passageRoleTone, passageRoles, passagesToCheck, personFunction,
  deletedTerminalText, lastTerminalSend, lateRuleNote, schoolToday, schoolZoneLabel, shortClassName, unknownPassagesText, verificationLabel, type Tone, type UnknownNumber,
} from "./presenceDesk";
import { TerminalExportPanel, type TerminalExportProps } from "./TerminalExportPanel";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { useNarrowPhone } from "../../hooks/useSmallPhone";
import { Reserved } from "../../components/ui/Reserved";
import { readTerminal, TERMINAL_READING } from "../../services/terminalRead";
import { knownAttendanceConnection, rememberAttendanceConnection } from "../../services/attendanceConnectionMemory";
import { NOT_CONNECTED_MESSAGE } from "../../../api/_lib/attendanceConnection.js";

const TONE_CLASS: Record<Tone, string> = {
  ok: "bg-emerald-50 text-emerald-800 border-emerald-200",
  wait: "bg-amber-50 text-amber-900 border-amber-200",
  grey: "bg-slate-100 text-slate-700 border-slate-200",
  bad: "bg-red-50 text-red-800 border-red-200",
};

export function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${TONE_CLASS[tone]}`}>{children}</span>;
}

export function Card({ title, description, children, wide = false, id, flushOnPhone = false }: { title: string; description?: React.ReactNode; children: React.ReactNode; wide?: boolean; id?: string; flushOnPhone?: boolean }) {
  // flushOnPhone (23/12/2026) : sous 640 px, ni cadre ni marge, pour laisser la place aux cartes de la liste.
  return <section id={id} className={`grid min-w-0 content-start gap-3 rounded border border-slate-200 bg-white p-3 shadow-sm sm:p-4 ${flushOnPhone ? "max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none" : ""} ${wide ? "lg:col-span-2" : ""}`}>
    <div className="min-w-0">
      <h3>{title}</h3>
      {description && <p className="note-titre">{description}</p>}
    </div>
    {children}
  </section>;
}

export function Line({ label, children }: { label: string; children: React.ReactNode }) {
  // 24/12/2026 : si le libellé et la valeur ne tiennent pas côte à côte (320 px, grand texte), la valeur passe
  // entière sur la ligne du dessous, à droite : jamais collée au libellé, jamais hors de la carte.
  return <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 border-b border-slate-100 py-1.5 text-sm last:border-b-0">
    <span className="min-w-0 max-w-full break-words text-slate-600">{label}</span>
    <span className="ml-auto min-w-0 max-w-full break-words text-right font-semibold text-ink">{children}</span>
  </div>;
}

const personKey = (personType: string | null, personId: string | null) => `${personType}:${personId}`;

function EnrollState({ label, at, inline = false }: { label: "Empreinte" | "Carte"; at: string | null; inline?: boolean }) {
  // Téléphone (23/12/2026) : pastille courte « Empreinte » / « Carte », verte avec ✓ si enregistrée, grise avec – sinon.
  if (inline) return <span title={`${label} : ${at ? "enregistrée" : "pas encore"}`} aria-label={`${label} : ${at ? "enregistrée" : "pas encore"}`}
    className={`inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${TONE_CLASS[at ? "ok" : "grey"]}`}>
    {at ? <Check className="h-3 w-3" aria-hidden /> : <Minus className="h-3 w-3" aria-hidden />}{label}
  </span>;
  return <span className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-ink">
    {at ? <Check className="h-4 w-4 text-emerald-600" aria-hidden /> : <Minus className="h-4 w-4 text-slate-400" aria-hidden />}{at ? "Enregistrée" : "Pas encore"}
  </span>;
}

function NumberCell({ person, small = false }: { person: BiometricDeskPerson; small?: boolean }) {
  return person.terminalNumber ? <span className={`whitespace-nowrap font-mono font-bold text-ink${small ? " text-xs leading-5" : ""}`}>{person.terminalNumber}</span> : <Pill tone="wait">Sans matricule</Pill>;
}

type TabKey = "numbers" | "passages" | "pending" | "export";

type Props = {
  schoolId: string; scope: "students" | "personnel";
  /** Ouvert par la notification : seulement les élèves pas encore enregistrés au terminal. */
  startUnregistered?: boolean;
  /** Onglet « Préparer le terminal » (22/12/2026) : donné seulement par les menus de l'Administrateur et du Secrétaire. */
  terminalExport?: TerminalExportProps;
};

/** Ni empreinte, ni carte, ni passage : le terminal ne connaît pas encore cet élève (26/12/2026). */
const UNREGISTERED = "pas-encore-enregistres";
const isUnregistered = (person: BiometricDeskPerson) => !person.fingerprintAt && !person.cardAt && !person.last;

export function PresenceDeskPage({ schoolId, scope, terminalExport, startUnregistered = false }: Props) {
  const students = scope === "students";
  const [overview, setOverview] = useState<BiometricOverview | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [assigning, setAssigning] = useState<{ number: string; personKey: string } | null>(null);
  const [assigned, setAssigned] = useState<{ number: string; name: string; count: number } | null>(null);
  const [filter, setFilter] = useState(startUnregistered ? UNREGISTERED : "");
  /** « Plus tard » : le numéro attribué est replié jusqu'à la prochaine ouverture (rien ne change dans la base). */
  const [later, setLater] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  /** Onglet choisi ; avant tout choix : « À traiter » s'il reste quelque chose, sinon « Numéros ». */
  const [chosen, setChosen] = useState<TabKey | null>(startUnregistered ? "numbers" : null);
  const today = schoolToday(overview?.timeZone);
  const narrow = useNarrowPhone();
  const remembered = useMemo(() => knownAttendanceConnection(schoolId), [schoolId]);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const value = await readTerminal(() => requestBiometricOverview({ schoolId, date: schoolToday(overview?.timeZone), withPending: true }));
      setOverview(value);
      if (value.connection) rememberAttendanceConnection(schoolId, value.connection);
    }
    catch (error) { setLoadError(error); }
  // Le fuseau vient de la première lecture ; on ne relit pas à chaque changement.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId]);
  useEffect(() => { void load(); }, [load]);

  const people = useMemo(() => overview?.people ?? [], [overview]);
  const byKey = useMemo(() => new Map(people.map((person) => [personKey(person.personType, person.personId), person])), [people]);
  // 29/12/2026 (Pacifique) : du plus récent au plus ancien, heure exacte à la seconde ; toutes les listes ci-dessous gardent cet ordre.
  const passages = useMemo(() => newestFirst(overview?.passages ?? []), [overview]);
  const pending = useMemo(() => newestFirst(overview?.pending ?? []), [overview]);
  const toCheck = useMemo(() => passagesToCheck(pending), [pending]);
  const accepted = useMemo(() => acceptedPassages(passages), [passages]);
  // Règle de l'arrivée : seul le 1er passage du jour peut être « En retard » ; les suivants ne sont pas affichés.
  const roles = useMemo(() => passageRoles(passages), [passages]);
  // Décision de Pacifique (22/12/2026) : la liste montre seulement le 1er passage de chaque personne par jour.
  const shownPassages = useMemo(() => firstPassagesOnly(passages), [passages]);
  const unknownNumbers = useMemo(() => groupUnknownNumbers(pending), [pending]);
  // Numéro déjà attribué à la main mais anciens passages pas encore comptés : « Les compter aussi » reste proposé.
  const assignedTo = useMemo(() => new Map((overview?.numbers ?? []).map((row) => [row.number, byKey.get(personKey(row.personType, row.personId))?.name ?? "une personne de l'école"])), [overview, byKey]);
  const pendingCount = toCheck.length + unknownNumbers.length;
  const groupOf = useCallback((person: BiometricDeskPerson) => students ? shortClassName(person.className) || "Sans classe" : functionGroup(person), [students]);
  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    people.forEach((person) => counts.set(groupOf(person), (counts.get(groupOf(person)) ?? 0) + 1));
    return [...counts.entries()].sort((left, right) => left[0].localeCompare(right[0], "fr", { numeric: true }));
  }, [people, groupOf]);
  // Liste rangée par numéro (PER000001, PER000002…), « Sans matricule » en premier ; recherche par nom ou matricule.
  const sortedPeople = useMemo(() => [...people].sort(byTerminalNumber), [people]);
  const needle = searchText(search);
  const shownPeople = sortedPeople.filter((person) => (!filter || (filter === UNREGISTERED ? isUnregistered(person) : groupOf(person) === filter))
    && (!needle || searchText(person.name).includes(needle) || searchText(person.terminalNumber ?? "").includes(needle.replace(/[^a-z0-9]/g, ""))));
  /** « 07 h 12 » aujourd'hui, « 18/12 à 07 h 12 » un autre jour ; rien s'il n'y a aucun passage. */
  const lastShort = (person: BiometricDeskPerson) => !person.last?.localDate ? null
    : person.last.localDate === today && person.last.localTime && person.last.outcome !== "to_check" && person.last.outcome !== "incomplete" ? hourText(person.last.localTime) : lastPassageText(person);
  const { lastSync, nothingReceived } = lastTerminalSend(overview?.terminals ?? [], passages.length);
  const lateAfter = dayLateAfter(passages);
  const zone = schoolZoneLabel(overview?.timeZone);
  const peopleWord = students ? (people.length > 1 ? "élèves" : "élève") : (people.length > 1 ? "membres" : "membre");

  /** Sous 360 px, le nombre seul, comme dans la Fiche de présence : la liste tient en entier, sans défiler (26/12/2026). */
  const peopleUnit = narrow ? "" : ` ${peopleWord}`;

  const nameOf = (passage: BiometricPassageRow) => byKey.get(personKey(passage.personType, passage.personId))?.name ?? (passage.personId ? "Personne de l'école" : "Numéro inconnu");
  const detailOf = (passage: BiometricPassageRow) => {
    const person = byKey.get(personKey(passage.personType, passage.personId));
    if (!person) return "";
    return students ? shortClassName(person.className) : personFunction(person);
  };

  async function run(key: string, action: () => Promise<string | void>) {
    setBusy(key); setActionError(null); setMessage("");
    try {
      const done = await action();
      if (done) setMessage(done);
      await load();
    } catch (error) { setActionError(error); }
    finally { setBusy(""); }
  }

  const accept = (passage: BiometricPassageRow) => run(`accept:${passage.id}`, async () => {
    await acceptBiometricPassageRequest({ schoolId, passageId: passage.id });
    return `Heure ${hourText(passage.correctedLocalTime)} acceptée pour ${nameOf(passage)}.`;
  });
  const ignore = (key: string, passageIds: string[]) => run(`ignore:${key}`, async () => {
    for (let start = 0; start < passageIds.length; start += 100) await ignoreBiometricPassagesRequest({ schoolId, passageIds: passageIds.slice(start, start + 100) });
    return passageIds.length > 1 ? `${passageIds.length} passages ignorés (gardés dans l'historique).` : "Passage ignoré (gardé dans l'historique).";
  });
  const assign = (group: UnknownNumber) => {
    const person = assigning ? byKey.get(assigning.personKey) : undefined;
    if (!person) return;
    void run(`assign:${group.number}`, async () => {
      await assignBiometricNumberRequest({ schoolId, personType: person.personType, personId: person.personId, number: group.number });
      setAssigning(null);
      setAssigned({ number: group.number, name: person.name, count: group.count });
    });
  };
  const countPast = (number: string) => run(`count:${number}`, async () => {
    const result = await countPastBiometricPassagesRequest({ schoolId, number });
    setAssigned(null);
    const manual = result.manualKept ? ` ${result.manualKept} présence(s) saisie(s) à la main gardée(s).` : "";
    return `${result.counted} passage(s) compté(s) pour le n° ${number}.${manual}`;
  });

  // 26/12/2026 (Pacifique) : l'état d'abord, comme la Fiche de présence. Jamais lu = une seule ligne « Vérification… », sans
  // cartes grises ; école pas encore active = le message tout de suite (numéros et préparation du terminal restent utilisables).
  const connection = overview ? overview.connection : remembered;
  const notActive = connection?.connected === false && <Notice tone="info" data-presence-non-active data-texte-gauche>{NOT_CONNECTED_MESSAGE}</Notice>;
  if (!overview && !loadError && !connection?.connected) return <div className="grid min-w-0 gap-4" data-presence-verification data-texte-gauche>
    {notActive}
    <StatusLoading label={notActive ? "Chargement des numéros…" : TERMINAL_READING} className="text-sm text-slate-600" />
  </div>;
  if (!overview && !loadError) return <LoadingSkeleton label="Chargement des passages et des numéros…" shape="cards" count={3} />;
  if (!overview) return <div data-texte-gauche><ErrorNotice error={loadError} load="Les passages du terminal n'ont pas pu être chargés" onRetry={load} /></div>;

  const active: TabKey = chosen ?? (pendingCount > 0 ? "pending" : "numbers");
  // Onglets (23/12/2026) : une rangée de petits onglets fixes en haut ; chacun n'affiche que son contenu.
  // « title » et « detail » sont lus à voix haute ; « short » et « count » sont affichés.
  const tabs: { key: TabKey; title: string; short: string; detail: string; count?: number; alert?: boolean }[] = [
    { key: "numbers" as const, title: "Numéros", short: "Numéros", detail: `${people.length} ${peopleWord}`, count: people.length },
    { key: "passages" as const, title: "Passages", short: "Passages", detail: `${shownPassages.length} aujourd'hui`, count: shownPassages.length },
    { key: "pending" as const, title: "À traiter", short: "À traiter", detail: pendingCount ? `${pendingCount} à traiter` : "rien à traiter", count: pendingCount, alert: true },
    ...(terminalExport ? [{ key: "export" as const, title: "Préparer le terminal", short: "Préparer", detail: "fichier Excel" }] : []),
  ];

  return <div className="grid min-w-0 gap-4" data-presence-desk={scope}>
    <div className="sticky -top-4 z-20 -mt-4 border-b border-slate-200 bg-white pt-4"><ButtonBar role="tablist" aria-label="Parties de l'écran" data-presence-tabs className="flex min-w-0 gap-1">
      {tabs.map((tab) => {
        const selected = active === tab.key;
        return <button key={tab.key} type="button" role="tab" aria-selected={selected} aria-label={`${tab.title}, ${tab.detail}`} onClick={() => setChosen(tab.key)} data-tab={tab.key}
          className={`-mb-px flex min-w-0 flex-auto items-center justify-center gap-1.5 border-b-2 px-1 pb-1.5 pt-1 text-sm font-bold leading-tight min-[480px]:flex-none min-[480px]:px-3 ${selected ? "border-ink text-ink" : "border-transparent text-slate-600"}`}>
          <span className="whitespace-nowrap">{tab.short}</span>
          {tab.count === undefined ? null : tab.alert
            ? tab.count > 0 && <span className="inline-flex min-w-[1.25rem] justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white" data-pending-badge>{tab.count}</span>
            : <span className={`whitespace-nowrap text-[11px] font-semibold min-[480px]:text-xs ${selected ? "text-ink" : "text-slate-500"}`}><Reserved longest="0000">{tab.count}</Reserved></span>}
          {tab.alert && tab.count === 0 && <span className="min-w-[1.25rem]" aria-hidden="true" />}
        </button>;
      })}
    </ButtonBar></div>
    {notActive}
    {active === "export" && terminalExport ? <TerminalExportPanel {...terminalExport} people={people} /> : <>
    {message && <Notice tone="info" role="status">{message}</Notice>}
    <ErrorNotice error={actionError} />
    {loadError ? <ErrorNotice error={loadError} load="Les passages du terminal n'ont pas pu être rechargés" onRetry={load} /> : null}

    {active === "pending" && <div className="grid min-w-0 gap-4 lg:grid-cols-2" data-tab-panel="pending">
      <Card title="À vérifier : heure du terminal" description={students ? "L'horloge du terminal était fausse : aucune présence n'a été écrite toute seule." : "L'horloge du terminal était fausse : rien n'a été compté tout seul."}>
        {toCheck.length === 0 && accepted.length === 0 && <p className="text-sm text-slate-500">Aucun passage à vérifier.</p>}
        {toCheck.map((passage) => <div key={passage.id} className="grid min-w-0 gap-1 rounded border border-slate-200 p-3" data-to-check>
          <div className="flex min-w-0 items-start justify-between gap-2"><b className="min-w-0 break-words text-sm text-ink">{passage.personNumber} · {nameOf(passage)}</b><Pill tone="wait">{passage.outcome === "incomplete" ? "Incomplet" : "À vérifier"}</Pill></div>
          {detailOf(passage) && <Line label={students ? "Classe" : "Fonction"}>{detailOf(passage)}</Line>}
          {dayUnknown(passage) ? <Line label="Jour">Inconnu : l'horloge du terminal était fausse. Si besoin, notez la présence à la main.</Line> : passage.localDate !== today && <Line label="Jour">{dayText(passage.localDate)}</Line>}
          <Line label="Heure du terminal"><span className="whitespace-nowrap">{hourText(passage.localTime)}</span></Line>
          {deletedTerminalText(passage) && <Line label="Terminal">{deletedTerminalText(passage)}</Line>}
          {passage.outcome === "incomplete"
            ? <Line label="Vérification">{verificationLabel(passage.verification)} seule (carte et empreinte exigées)</Line>
            : !dayUnknown(passage) && <Line label="Écart d'horloge"><span className="whitespace-nowrap">{driftText(passage.clockDriftSeconds)}</span></Line>}
          {passage.correctedLocalTime && <Line label="Heure corrigée proposée"><span className="whitespace-nowrap">{hourText(passage.correctedLocalTime)}</span></Line>}
          <ButtonBar className="mt-1 grid gap-2 sm:grid-cols-2">
            {passage.outcome === "to_check" && passage.correctedLocalTime && <button type="button" className="primary-button justify-center" disabled={Boolean(busy)} onClick={() => void accept(passage)}>
              <ButtonLoading busy={busy === `accept:${passage.id}`} label="Acceptation…" shortLabel="Acceptation…">{`Accepter ${hourText(passage.correctedLocalTime)}`}</ButtonLoading>
            </button>}
            <button type="button" className="secondary-button justify-center" disabled={Boolean(busy)} onClick={() => void ignore(passage.id, [passage.id])}>
              <ButtonLoading busy={busy === `ignore:${passage.id}`} label="Ignorer…" shortLabel="Ignorer…">Ignorer</ButtonLoading>
            </button>
          </ButtonBar>
        </div>)}
        {accepted.map((passage) => <div key={passage.id} className="grid min-w-0 gap-1 rounded border border-slate-200 p-3" data-accepted>
          <div className="flex min-w-0 items-start justify-between gap-2"><b className="min-w-0 break-words text-sm text-ink">{passage.personNumber} · {nameOf(passage)}</b><Pill tone="ok">Accepté</Pill></div>
          <Line label="Heure acceptée"><span className="whitespace-nowrap">{hourText(passage.resolution?.acceptedLocalTime ?? passage.correctedLocalTime)}</span> (terminal : <span className="whitespace-nowrap">{hourText(passage.localTime)}</span>)</Line>
          <Line label="Par">{passage.resolution?.byName ?? "—"}{passage.resolution?.at ? `, ${dateHourText(passage.resolution.at, overview.timeZone)}` : ""}</Line>
        </div>)}
      </Card>

      <Card title="Numéros inconnus" description="Ce numéro n'est le matricule d'aucune personne de l'école (ancien numéro, faute de frappe…). Il peut être un élève ou un membre du personnel.">
        {unknownNumbers.length === 0 && <p className="text-sm text-slate-500">Aucun numéro inconnu.</p>}
        {unknownNumbers.map((group) => {
          const owner = assigned?.number === group.number ? assigned.name : assignedTo.get(group.number);
          if (owner && later.includes(group.number)) return null;
          if (owner) return <div key={group.number} className="grid min-w-0 gap-2 rounded border border-slate-200 p-3" data-assigned={group.number}>
            <div className="flex min-w-0 items-start justify-between gap-2"><b className="min-w-0 break-words text-sm text-ink">N° {group.number} → {owner}</b><Pill tone="ok">Attribué</Pill></div>
            <p className="rounded bg-slate-50 p-2 text-sm text-slate-700">{group.count > 1 ? `${group.count} passages déjà reçus` : "1 passage déjà reçu"} avec ce numéro ne {group.count > 1 ? "comptent" : "compte"} pas encore. Une présence saisie à la main n'est jamais remplacée.</p>
            <ButtonBar className="grid gap-2 sm:grid-cols-2">
              <button type="button" className="primary-button justify-center" disabled={Boolean(busy)} onClick={() => void countPast(group.number)}><ButtonLoading busy={busy === `count:${group.number}`} label="Comptage…" shortLabel="Comptage…">Les compter aussi</ButtonLoading></button>
              <button type="button" className="secondary-button justify-center" disabled={Boolean(busy)} onClick={() => { setAssigned(null); setLater((list) => [...list, group.number]); }}>Plus tard</button>
            </ButtonBar>
          </div>;
          const looksLikeMatricule = /^(ACD\d{6,}|PER\d{6,})$/.test(group.number);
          const open = assigning?.number === group.number;
          return <div key={group.number} className="grid min-w-0 gap-2 rounded border border-slate-200 p-3" data-unknown-number={group.number}>
            <div className="flex min-w-0 items-start justify-between gap-2"><b className="min-w-0 break-words text-sm text-ink">N° {group.number}</b><Pill tone="grey">Inconnu</Pill></div>
            <Line label="Passages">{unknownPassagesText(group)}</Line>
            {looksLikeMatricule && <p className="break-words text-sm text-slate-600">Ce numéro a la forme d'un matricule qui n'existe pas dans l'école : vérifiez le numéro tapé sur le terminal.</p>}
            {open && <label className="grid gap-1 text-sm font-semibold text-slate-700">{students ? "Élève" : "Membre du personnel"}
              <select className="input" value={assigning.personKey} onChange={(event) => setAssigning({ number: group.number, personKey: event.target.value })}>
                <option value="">Choisir</option>
                {people.map((person) => <option key={personKey(person.personType, person.personId)} value={personKey(person.personType, person.personId)}>{person.name} · {groupOf(person)}</option>)}
              </select>
            </label>}
            <ButtonBar className="grid gap-2 sm:grid-cols-2">
              {!looksLikeMatricule && (open
                ? <button type="button" className="primary-button justify-center" disabled={Boolean(busy) || !assigning.personKey} onClick={() => assign(group)}><ButtonLoading busy={busy === `assign:${group.number}`} label="Attribution…" shortLabel="Attribution…">Attribuer</ButtonLoading></button>
                : <button type="button" className="primary-button justify-center" disabled={Boolean(busy)} onClick={() => setAssigning({ number: group.number, personKey: "" })}>{students ? "Attribuer à un élève" : "Attribuer à un membre"}</button>)}
              {open
                ? <button type="button" className="secondary-button justify-center" disabled={Boolean(busy)} onClick={() => setAssigning(null)}>Annuler</button>
                : <button type="button" className="secondary-button justify-center" disabled={Boolean(busy)} onClick={() => void ignore(group.number, group.passageIds)}><ButtonLoading busy={busy === `ignore:${group.number}`} label="Ignorer…" shortLabel="Ignorer…">Ignorer</ButtonLoading></button>}
            </ButtonBar>
          </div>;
        })}
      </Card>
    </div>}

    {active === "numbers" && <div data-tab-panel="numbers">
      <Card flushOnPhone title="Numéro pour le terminal" description="C'est le matricule sans les tirets. À taper tel quel dans le terminal, une seule fois : il ne change jamais.">
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          <input type="search" className="input min-w-0" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nom ou matricule" aria-label="Rechercher par nom ou matricule" data-people-search />
          <ButtonBar phoneOnly>
          <select className="input min-w-0" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label={students ? "Classe" : "Fonction"} data-reserve={filter ? undefined : students ? `Toutes mes classes (0000${peopleUnit})` : `Toutes les fonctions (000${peopleUnit})`}>
            <option value="">{students ? `Toutes mes classes (${people.length}${peopleUnit})` : `Toutes les fonctions (${people.length}${peopleUnit})`}</option>
            {students && <option value={UNREGISTERED}>Pas encore enregistrés ({people.filter(isUnregistered).length})</option>}
            {groups.map(([label, count]) => <option key={label} value={label}>{label} ({count})</option>)}
          </select>
          </ButtonBar>
        </div>
        {shownPeople.length === 0 && <p className="text-sm text-slate-500">{needle ? "Aucun nom ni matricule ne correspond à la recherche." : students ? "Aucun élève dans vos sections." : "Aucun membre du personnel."}</p>}
        <div className="grid min-w-0 gap-2 min-[900px]:hidden" data-people-list>
          {shownPeople.map((person) => <div key={personKey(person.personType, person.personId)} className="grid min-w-0 gap-1 rounded border border-slate-200 px-3 py-2" data-person-card>
            <div className="flex min-w-0 items-start justify-between gap-2"><b className="min-w-0 text-sm text-ink">{person.name}</b><NumberCell person={person} small /></div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
              <span className="min-w-0">{students ? shortClassName(person.className) || "Sans classe" : groupOf(person) === "Enseignants" ? personFunction(person) : groupOf(person)}</span>
              <span className="flex shrink-0 gap-1"><EnrollState label="Empreinte" at={person.fingerprintAt} inline /><EnrollState label="Carte" at={person.cardAt} inline /></span>
              {lastShort(person) && <span className="whitespace-nowrap">Dernier passage : {lastShort(person)}</span>}
            </div>
          </div>)}
        </div>
        {shownPeople.length > 0 && <ReliefTable simple className="hidden min-[900px]:block"><div className="hidden min-w-0 overflow-x-auto rounded border border-slate-200 min-[900px]:block" data-people-table>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600"><tr>
              {["Nom", "Numéro pour le terminal", students ? "Classe" : "Fonction", "Empreinte", "Carte", "Dernier passage"].map((title) => <th key={title} className="whitespace-nowrap px-3 py-2 font-bold">{title}</th>)}
            </tr></thead>
            <tbody>{shownPeople.map((person) => <tr key={personKey(person.personType, person.personId)} className="border-t border-slate-100">
              <td className="px-3 py-2 font-semibold text-ink">{person.name}</td>
              <td className="px-3 py-2"><NumberCell person={person} /></td>
              <td className="px-3 py-2">{students ? shortClassName(person.className) : personFunction(person)}</td>
              <td className="px-3 py-2"><EnrollState label="Empreinte" at={person.fingerprintAt} /></td>
              <td className="px-3 py-2"><EnrollState label="Carte" at={person.cardAt} /></td>
              <td className="whitespace-nowrap px-3 py-2">{lastShort(person) ?? "—"}</td>
            </tr>)}</tbody>
          </table>
        </div></ReliefTable>}
      </Card>
    </div>}

    {active === "passages" && <div data-tab-panel="passages">
      <Card title="Passages du jour" description={[dayText(today), `heure de ${zone}`, lateAfter ? `heure limite ${hourText(lateAfter)}` : "", lastSync ? `dernier envoi ${dateHourText(lastSync, overview.timeZone)}` : nothingReceived ? "aucun envoi reçu" : ""].filter(Boolean).join(" · ")}>
        {shownPassages.length === 0 && <p className="text-sm text-slate-500">Aucun passage reçu aujourd'hui.</p>}
        <div className="grid min-w-0 gap-2 min-[900px]:hidden" data-passages-list>
          {shownPassages.map((passage) => {
            const person = byKey.get(personKey(passage.personType, passage.personId));
            const shown = passage.resolution?.action === "accepted" ? (passage.resolution.acceptedOutcome ?? passage.outcome) : passage.outcome;
            return <div key={passage.id} className="flex min-w-0 items-start justify-between gap-3 rounded border border-slate-200 p-3">
              <div className="min-w-0"><b className="block break-words text-sm text-ink">{nameOf(passage)}</b>
                <small className="break-words text-xs text-slate-600">{[passage.personNumber, detailOf(passage), verificationLabel(passage.verification).toLowerCase(), passage.resolution?.action === "accepted" ? `heure acceptée (terminal ${hourText(passage.localTime)})` : passage.outcome === "to_check" ? "heure du terminal" : "", lateRuleNote(passage), deletedTerminalText(passage)].filter(Boolean).join(" · ")}</small></div>
              <div className="grid shrink-0 justify-items-end gap-1"><b className="whitespace-nowrap text-sm text-ink">{passageClock(passage)}</b><Pill tone={passage.resolution?.action === "ignored" ? "grey" : passageRoleTone(roles.get(passage.id), shown)}>{passage.resolution?.action === "ignored" ? "Ignoré" : passageRoleLabel(roles.get(passage.id), shown, person?.gender)}</Pill></div>
            </div>;
          })}
        </div>
        {shownPassages.length > 0 && <ReliefTable simple className="hidden min-[900px]:block"><div className="hidden min-w-0 overflow-x-auto rounded border border-slate-200 min-[900px]:block" data-passages-table>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600"><tr>
              {["Heure", "Numéro pour le terminal", students ? "Élève" : "Membre", students ? "Classe" : "Fonction", "Vérification", "Résultat"].map((title) => <th key={title} className="whitespace-nowrap px-3 py-2 font-bold">{title}</th>)}
            </tr></thead>
            <tbody>{shownPassages.map((passage) => {
              const person = byKey.get(personKey(passage.personType, passage.personId));
              const shown = passage.resolution?.action === "accepted" ? (passage.resolution.acceptedOutcome ?? passage.outcome) : passage.outcome;
              return <tr key={passage.id} className="border-t border-slate-100">
                <td className="whitespace-nowrap px-3 py-2 font-semibold">{passageClock(passage)}</td>
                <td className="whitespace-nowrap px-3 py-2 font-mono">{passage.personNumber}</td>
                <td className="px-3 py-2">{nameOf(passage)}</td>
                <td className="px-3 py-2">{detailOf(passage) || "—"}</td>
                <td className="px-3 py-2">{verificationLabel(passage.verification)}{lateRuleNote(passage) && <small className="block text-xs text-slate-600">{lateRuleNote(passage)}</small>}{deletedTerminalText(passage) && <small className="block text-xs text-slate-600">{deletedTerminalText(passage)}</small>}</td>
                <td className="px-3 py-2"><Pill tone={passage.resolution?.action === "ignored" ? "grey" : passageRoleTone(roles.get(passage.id), shown)}>{passage.resolution?.action === "ignored" ? "Ignoré" : passageRoleLabel(roles.get(passage.id), shown, person?.gender)}</Pill></td>
              </tr>;
            })}</tbody>
          </table>
        </div></ReliefTable>}
      </Card>
    </div>}
    </>}
  </div>;
}
