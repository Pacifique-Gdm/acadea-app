// MAQUETTES (Pacifique, 29/12/2026) : « Réunions » pour l'Administrateur, le Secrétaire et l'enseignant invité. Dessins seulement, avec les vrais
// composants et styles d'Acadéa et des données fictives : rien ici ne parle au serveur, rien n'est dans l'application (aucun code d'écran avant son oui).
// ?role=school_admin | secretary | teacher ; ?vue=menu | liste | creation | detail | modification | annulation | cloche | accueil
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Baby, Building2, CalendarClock, CalendarOff, CalendarDays, CircleUserRound, Clock3, Fingerprint, GraduationCap, HeartPulse, Megaphone, Upload, UserPlus, UsersRound, Wallet } from "lucide-react";
import { dayText, hoursText, whenText } from "../../api/_lib/meetingRules.js";
import { BottomNavigation } from "../../src/components/layout/BottomNavigation";
import { Header } from "../../src/components/layout/Header";
import { SecretaryBottomNavigation } from "../../src/components/layout/SecretaryBottomNavigation";
import { TeacherBottomNavigation } from "../../src/components/layout/TeacherBottomNavigation";
import { MessageDrawerContent } from "../../src/components/messages/MessageDrawerContent";
import { MessagingDrawerShell } from "../../src/components/messages/MessagingDrawerShell";
import { AdminDrawer } from "../../src/components/ui/AdminDrawer";
import { ButtonBar } from "../../src/components/ui/ButtonBar";
import { DashboardCard } from "../../src/components/ui/DashboardCard";
import { FrenchDateField } from "../../src/components/ui/FrenchDateField";
import { MenuFamilies, type MenuFamily, type MenuTool } from "../../src/components/ui/MenuFamilies";
import { Notice } from "../../src/components/ui/Notice";
import { busyText } from "../../src/modules/meetings/meetingView";
import { startCoupureMots } from "../../src/utils/coupureMots";
import type { AppData, AppNotification, AppUser, School, SchoolYear } from "../../src/types";
// Les mêmes styles que src/main.tsx, dans le même ordre.
import "../../src/styles.css";
import "../../src/styles/lot2-fenetres.css";
import "../../src/styles/lateral.css";
import "../../src/styles/barreUneLigne.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";
import "../../src/styles/barreDuHaut.css";
import "../../src/styles/espaceGauche.css";

const query = new URLSearchParams(location.search), vue = query.get("vue") ?? "liste", role = (query.get("role") ?? "school_admin") as AppUser["role"];
const noop = () => undefined;
const year: SchoolYear = { id: "y", schoolId: "a", name: "2026-2027", startsAt: "2026-09-01", endsAt: "2027-07-02", status: "active" };
const school = { id: "a", name: "Complexe Scolaire Essai", address: "Kinshasa", email: "", phone: "", activeSchoolYearId: "y", status: "active", timeZone: "Africa/Kinshasa" } as unknown as School;
const names: Partial<Record<AppUser["role"], string>> = { school_admin: "Mbombo Grâce", secretary: "Tshala Ruth", teacher: "Mbuyi Kalala Jeanne" };
const FUNCTIONS: Partial<Record<AppUser["role"], string>> = { school_admin: "Administrateur", secretary: "Secrétaire", teacher: "Enseignant" };
const user = { id: "u", name: names[role], email: "essai@example.invalid", role, schoolId: "a", status: "active" } as unknown as AppUser;
const data = { users: [user], schools: [school], schoolYears: [year], students: [], parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [] } as unknown as AppData;
const me = `${names[role]}, ${FUNCTIONS[role]}`;

type Slot = { date: string; startTime: string; endTime: string; place: string };
type Meeting = Slot & { id: string; title: string; who: string; people: string[]; state?: "changed" | "cancelled"; before?: Partial<Slot>; traces: string[] };
const council: Meeting = { id: "1", title: "Conseil des titulaires", date: "2027-01-14", startTime: "10:20", endTime: "11:10", place: "Bibliothèque", state: "changed", before: { date: "2027-01-13", startTime: "13:00", endTime: "14:30", place: "Salle des professeurs" }, who: "3 enseignants choisis",
  people: ["Mbuyi Kalala Jeanne|Primaire", "Kabeya Mwamba Luc|Primaire", "Ngalula Kapinga Rose-Antoinette|Primaire, Secondaire"], traces: ["Créée par Kasongo Marie, Directeur des études, le 04/01/2027 à 8 h 30", `Modifiée par ${role === "teacher" ? "Mbombo Grâce, Administrateur" : me}, le 05/01/2027 à 9 h 10`] };
const plain: Meeting = { id: "2", title: "Préparation de la remise des bulletins", date: "2027-01-15", startTime: "13:00", endTime: "14:30", place: "Salle des professeurs", who: "Toute l'école (24 enseignants)", people: [], traces: ["Créée par Mbombo Grâce, Administrateur, le 04/01/2027 à 11 h 05"] };
const gone: Meeting = { id: "3", title: "Réunion de section", date: "2027-01-16", startTime: "14:00", endTime: "15:00", place: "Bibliothèque", state: "cancelled", who: "Section Primaire (8 enseignants)", people: [], traces: ["Créée par Mukendi Alain, Préfet d'études, le 04/01/2027 à 9 h 00", "Annulée par Kasongo Marie, Directeur des études, le 05/01/2027 à 7 h 45"] };

const LINE = "Une réunion annulée reste visible, avec la mention «\u00a0Annulée\u00a0».";
const TABS = ["Nouvelle réunion", "Réunions"] as const;
/** Petits onglets, comme « Vacances et congés » : sous le titre, au-dessus du formulaire. */
const tabs = (active: typeof TABS[number]) => <div className="-my-3 sm:max-w-sm"><ButtonBar role="tablist" aria-label="Réunions" className="grid grid-cols-2 !gap-0">
  {TABS.map((label) => <button key={label} type="button" role="tab" aria-selected={active === label} className={`-mb-px min-h-11 min-w-0 border-b-[3px] px-4 py-2 text-center text-sm ${active === label ? "border-ink font-bold text-ink" : "border-transparent text-slate-600"}`}>{label}</button>)}
</ButtonBar></div>;
function Mark({ state }: { state?: Meeting["state"] }) {
  if (!state) return null;
  return <span data-maquette-badge className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${state === "cancelled" ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>{state === "cancelled" ? "Annulée" : "Modifiée"}</span>;
}
/** Chaque élément changé : le nouveau, puis « Avant : … » juste dessous. */
function When({ meeting }: { meeting: Meeting }) {
  const { before } = meeting, old = (text: ReactNode) => <span className="block text-slate-600" data-maquette-avant>Avant : {text}</span>;
  return <p data-texte-non className="grid min-w-0 gap-0.5 break-words"><b>{dayText(meeting.date)}</b>{before?.date && old(dayText(before.date))}
    <span className="block whitespace-nowrap font-semibold" data-meeting-hour>{hoursText(meeting)}</span>{before?.startTime && old(<span className="whitespace-nowrap">{hoursText(before as Slot)}</span>)}
    <span className="block">{meeting.place}</span>{before?.place && old(before.place)}</p>;
}
const Traces = ({ lines }: { lines: string[] }) => <div className="min-w-0 break-words border-t border-slate-200 pt-2 text-xs text-slate-600">{lines.map((line) => <p key={line} data-texte-non data-meeting-trace>{line.replace(/ à (\d+) h (\d+)$/, "\u00a0à\u00a0$1\u00a0h\u00a0$2")}</p>)}</div>;
const ChangeButtons = () => <ButtonBar className="grid gap-2" style={{ gridTemplateColumns: "minmax(max-content, 1fr) minmax(max-content, 1fr)" }}>
  <button type="button" className="secondary-button justify-center px-2">Modifier</button>
  <button type="button" className="secondary-button justify-center px-2">Annuler la réunion</button>
</ButtonBar>;
const Confirm = ({ meeting }: { meeting: Meeting }) => <div className="grid gap-2" data-maquette-confirmation>
  <p className="font-semibold">Annuler la réunion «&nbsp;{meeting.title}&nbsp;»&nbsp;? Les enseignants seront prévenus. Elle restera visible.</p>
  <ButtonBar className="grid gap-2" style={{ gridTemplateColumns: "minmax(max-content, 1fr) minmax(max-content, 1fr)" }}>
    <button type="button" className="secondary-button justify-center px-2">Non</button>
    <button type="button" className="inline-flex items-center justify-center rounded bg-red-700 px-2 py-2 text-sm font-semibold text-white">Annuler la réunion</button>
  </ButtonBar>
</div>;
function Card({ meeting, confirming }: { meeting: Meeting; confirming?: boolean }) {
  const quiet = meeting.state === "cancelled";
  return <article className={`grid min-w-0 content-start gap-2 rounded border border-slate-300 p-3 text-sm sm:p-4 ${quiet ? "bg-slate-100 text-slate-600" : "bg-white text-ink"}`}>
    <div className="flex min-w-0 items-start justify-between gap-2"><h3 className="min-w-0">{meeting.title}</h3><Mark state={meeting.state} /></div>
    <When meeting={meeting} />
    <p data-texte-non className="break-words text-slate-600">{meeting.who}</p>
    {confirming ? <Confirm meeting={meeting} /> : <>
      <button type="button" className="secondary-button w-full justify-center">Voir le détail</button>
      {!quiet && <ChangeButtons />}
    </>}
    <Traces lines={meeting.traces} />
  </article>;
}
const list = (confirming = false) => <AdminDrawer title="Réunions" width="full" onClose={noop} closeLabel="Fermer les réunions" toolbar={tabs("Réunions")}>
  <div className="grid min-w-0 gap-3"><p className="note-titre" data-maquette-note>{LINE}</p>
    <div className="grid min-w-0 gap-3 md:grid-cols-2 lg:grid-cols-3"><Card meeting={council} confirming={confirming} /><Card meeting={plain} /><Card meeting={gone} /></div>
    <button type="button" className="secondary-button w-full justify-center sm:w-auto sm:justify-self-start">Voir les réunions passées (2)</button></div>
</AdminDrawer>;
const detail = <AdminDrawer title="Détail de la réunion" width="full" onClose={noop} closeLabel="Fermer le détail">
  <article className="mx-auto grid w-full min-w-0 max-w-2xl gap-4 text-sm text-ink">
    <div className="flex min-w-0 items-start justify-between gap-2"><h3 className="min-w-0">{council.title}</h3><Mark state="changed" /></div>
    <When meeting={council} />
    <section className="min-w-0 rounded border border-slate-300 p-3"><h3>Enseignants invités (3)</h3>
      <ul className="mt-2 grid min-w-0 gap-x-6 sm:grid-cols-2">{council.people.map((person) => <li key={person} className="min-w-0 break-words border-t border-slate-100 py-2"><b className="block">{person.split("|")[0]}</b><span className="text-slate-600">{person.split("|")[1]}</span></li>)}</ul></section>
    <ChangeButtons /><Traces lines={council.traces} />
  </article>
</AdminDrawer>;

function Form({ meeting, warned }: { meeting?: Meeting; warned: boolean }) {
  const field = "grid min-w-0 gap-1 text-sm font-semibold", choice = meeting ? "Choisis" : "Tous";
  return <form className="mx-auto grid w-full min-w-0 max-w-2xl gap-4" noValidate>
    <label className={field}>Titre<input className="input min-w-0" defaultValue={meeting?.title ?? "Assemblée de rentrée"} /></label>
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      <FrenchDateField label="Date" value={meeting?.date ?? "2027-01-14"} onChange={noop} />
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <label className={field}>Début<input className="input min-w-0" type="time" defaultValue={meeting?.startTime ?? "10:20"} /></label>
        <label className={field}>Fin<input className="input min-w-0" type="time" defaultValue={meeting?.endTime ?? "11:10"} /></label>
      </div>
    </div>
    <label className={field}><span>Lieu <span className="font-normal text-slate-600">(facultatif)</span></span><input className="input min-w-0" defaultValue={meeting?.place ?? "Salle des professeurs"} /></label>
    <fieldset className="grid min-w-0 gap-2"><legend className="mb-1 text-sm font-semibold">Enseignants concernés</legend>
      <ButtonBar className="grid grid-cols-3 gap-2">{["Tous", "Une section", "Choisis"].map((label) => <button key={label} type="button" aria-pressed={label === choice} className={`${label === choice ? "primary-button" : "secondary-button"} justify-center`}>{label}</button>)}</ButtonBar>
      {!meeting ? <p data-texte-non className="text-sm text-slate-600">Toute l'école : 24&nbsp;enseignants.</p> : <div className="grid min-w-0 gap-2 rounded border border-slate-300 p-3">
        <input className="input min-w-0" type="search" aria-label="Chercher un enseignant" placeholder="Chercher un enseignant" />
        <p data-texte-non className="text-sm font-semibold text-ink">3&nbsp;enseignants choisis sur 24</p>
        <div className="grid min-w-0 auto-rows-max gap-x-6 sm:grid-cols-2">{[...meeting.people, "Ilunga Tshibanda Paul|Secondaire"].map((person, index) => <label key={person} className="flex min-h-11 min-w-0 items-center gap-3 border-t border-slate-100 py-2 text-sm">
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-mint" defaultChecked={index < 3} /><span className="min-w-0 break-words font-semibold text-ink">{person.split("|")[0]}<span className="block text-xs font-normal text-slate-600">{person.split("|")[1]}</span></span></label>)}</div>
      </div>}
    </fieldset>
    {warned && <><Notice tone="wait" role="alert"><span data-maquette-avertissement>{busyText(meeting ? 1 : 2)}</span></Notice>
      <section className="min-w-0 rounded border border-slate-300 p-3"><h3>Cours à la même heure</h3><ul className="mt-2 grid min-w-0 gap-x-6 sm:grid-cols-2">
        {["Mbuyi Kalala Jeanne|Mathématiques, 3ème année primaire", "Kabeya Mwamba Luc|Français, 4ème année primaire"].slice(0, meeting ? 1 : 2).map((row) => <li key={row} className="min-w-0 break-words border-t border-slate-100 py-2 text-sm text-slate-600"><b className="block text-ink">{row.split("|")[0]}</b>{row.split("|")[1]}<span className="block whitespace-nowrap" data-meeting-hour>{hoursText({ startTime: "10:20", endTime: "11:10" })}</span></li>)}</ul></section></>}
    <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center">Retour</button><button type="button" className="primary-button justify-center">Enregistrer</button></ButtonBar>
  </form>;
}

// Menu : les vrais noms des outils de la famille « Personnes » de chaque rôle ; « Réunions » vient juste après « Vacances et congés ».
const tool = (key: string, title: string, description: string, icon: MenuTool["icon"]): MenuTool => ({ key, title, description, icon });
const leave = tool("schoolLeave", "Vacances et congés", "Pauses de l'école et congés du personnel.", CalendarOff), meetings = tool("staffMeetings", "Réunions", "Réunir les enseignants à une date et une heure.", UsersRound);
const presence = tool("staffAttendance", "Fiche de présence", "Arrivées du jour de tout le personnel de l’école, passées au terminal.", Fingerprint), parents = tool("parentsDirectory", "Parents / Tuteurs", "Annuaire interne des parents liés aux élèves.", UsersRound);
const medical = tool("medicalRecords", "Fiches médicales", "Création, consultation et suivi des fiches médicales des élèves.", HeartPulse), imports = tool("studentsImport", "Importer les élèves", "Remplir le modèle Excel, puis ajouter les élèves d'un coup.", Upload);
const people = role === "secretary" ? [imports, parents, presence, leave, meetings, tool("servicePersonnel", "Créer un personnel", "Ajouter un membre du personnel de l’école.", UserPlus), medical]
  : [imports, tool("personnel", "Personnels", "Personnel actif, archivage et réactivation des comptes internes.", UsersRound), presence, tool("staffSchedule", "Horaires du personnel", "Jours et heures de travail par fonction, avec des horaires spéciaux par personne.", CalendarClock), leave, meetings, parents, medical];
const other = (id: string, title: string, subtitle: string, icon: MenuFamily["icon"], colorClass: string, count: number): MenuFamily => ({ id, title, subtitle, icon, colorClass, tools: Array.from({ length: count }, (_, index) => tool(`${id}-${index}`, title, "", icon)) });
const families: MenuFamily[] = role === "secretary" ? [other("ecole", "École et organisation", "Horaire, identifiants des élèves et années scolaires.", Building2, "bg-ink", 4), { id: "personnes", title: "Personnes", subtitle: "Familles, personnel, réunions et santé des élèves.", icon: UsersRound, colorClass: "bg-blue-600", tools: people },
  other("argent", "Argent", "Prises en charge et répartition des frais.", Wallet, "bg-mint", 1), other("pedagogie", "Pédagogie et statistiques", "Ressources et chiffres sur les élèves.", GraduationCap, "bg-violet-600", 3), other("communication", "Communication et suivi", "Ce qui est publié et ce qui a été fait.", Megaphone, "bg-coral", 2), other("moi", "Mon espace", "Ce qui vous concerne personnellement.", CircleUserRound, "bg-slate-500", 3)]
  : [other("ecole", "École et organisation", "Réglages de l'établissement, année et horaire.", Building2, "bg-ink", 5), { id: "personnes", title: "Personnes", subtitle: "Personnel, familles, réunions et santé des élèves.", icon: UsersRound, colorClass: "bg-blue-600", tools: people },
    other("argent", "Argent", "Frais, répartition, rapports et prises en charge.", Wallet, "bg-mint", 4), other("pedagogie", "Pédagogie", "Suivi des conseillers et ressources.", GraduationCap, "bg-violet-600", 3), other("communication", "Communication et suivi", "Ce qui est publié et ce qui a été fait.", Megaphone, "bg-coral", 2), other("moi", "Mon espace", "Ce qui vous concerne personnellement.", Baby, "bg-slate-500", 3)];
const menu = <section className="grid min-w-0 gap-3"><div className="min-w-0"><h1>Menu</h1><p className="note-titre">Tous vos outils, rangés par famille.</p></div><MenuFamilies families={families} initialOpen={["personnes"]} /></section>;

// Accueil de l'enseignant : seulement ses réunions.
const home = <section className="grid min-w-0 gap-4"><DashboardCard title="Mes réunions" icon={UsersRound}><div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">{[council, plain, gone].map((meeting) => <article key={meeting.id} className="grid min-w-0 content-start gap-1 rounded border border-slate-200 p-3 text-sm text-slate-600">
    <div className="flex min-w-0 items-start justify-between gap-2"><h3 className={`min-w-0 ${meeting.state === "cancelled" ? "line-through" : ""}`}>{meeting.title}</h3><Mark state={meeting.state} /></div>
    <When meeting={meeting} />{meeting.id === "1" && <p data-maquette-avertissement className="break-words font-semibold text-amber-900">Vous avez cours à cette heure :<span className="block text-left">Mathématiques, 3ème année primaire.</span></p>}</article>)}</div></DashboardCard>
  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2"><DashboardCard title="Cours aujourd'hui – Mardi" icon={CalendarDays}><p className="text-sm text-slate-500">Aucun cours n'est programmé pour aujourd'hui.</p></DashboardCard><DashboardCard title="Prochain cours" icon={Clock3}><p className="text-sm text-slate-500">Vos cours de la journée sont terminés.</p></DashboardCard></div></section>;

// Cloche : textes proposés, plus courts que ceux du serveur (date et heure seulement, sans grand vide à 320) ; le signe invisible après le tiret garde « 13 h 00 – 14 h 30 » sur une ligne. Administrateur et Secrétaire : rien de nouveau, seuls les invités sont prévenus.
const notice = (id: string, title: string, body: string, createdAt: string, read = false) => ({ id, schoolId: "a", schoolYearId: "y", recipientUserId: "u", type: "staff_meeting", title, body: body.replace(/\u2013/g, "\u2013\u2060"), createdAt, read }) as unknown as AppNotification;
const notifications = role !== "teacher" ? [] : [
  notice("n1", "Réunion modifiée", `Maintenant prévue le ${whenText(council)}. Détail dans «\u00a0Mes réunions\u00a0».`, "2027-01-05T08:10:00Z"),
  notice("n2", "Réunion annulée", `La réunion du ${whenText(gone)} est annulée.`, "2027-01-05T06:45:00Z"),
  notice("n3", "Nouvelle réunion", `Prévue le ${whenText(plain)}. Détail dans «\u00a0Mes réunions\u00a0».`, "2027-01-04T10:05:00Z", true)];
const bell = <MessagingDrawerShell onClose={noop}><MessageDrawerContent user={user} data={data} yearData={{ ...data, notifications }} school={school} notifications={notifications} roleLabels={FUNCTIONS as Record<AppUser["role"], string>} /></MessagingDrawerShell>;

const DRAWERS: Record<string, ReactNode> = { liste: list(), annulation: list(true), detail, cloche: bell,
  creation: <AdminDrawer title="Réunions" width="full" onClose={noop} closeLabel="Fermer les réunions" toolbar={tabs("Nouvelle réunion")}><Form warned /></AdminDrawer>,
  modification: <AdminDrawer title="Modifier la réunion" width="full" onClose={noop} closeLabel="Fermer les réunions"><Form meeting={council} warned /></AdminDrawer> };
startCoupureMots();
createRoot(document.getElementById("root")!).render(<div className="flex h-screen flex-col overflow-hidden bg-[#f6f8fb]">
  {/* Pacifique, 29/12/2026 : textes justifiés, sans couper les mots. */}
  <style>{"[data-coupe] { -webkit-hyphens: none !important; hyphens: none !important; }"}</style>
  <Header user={user} data={data} yearData={data} school={school} year={year} unreadNotifications={role === "teacher" ? 2 : 0} notificationsOpen={false} isRefreshing={false} refreshError="" onRefresh={noop} onToggleNotifications={noop} onCloseNotifications={noop} onRealtimeNotifications={noop} onRealtimeMessages={noop} roleLabels={FUNCTIONS as Record<AppUser["role"], string>} />
  <main className="acadea-mobile-tables w-full min-w-0 flex-1 overflow-y-auto px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">{role === "teacher" ? home : menu}</main>
  {role === "teacher" ? <TeacherBottomNavigation activeTab="dashboard" onTab={noop} /> : role === "secretary" ? <SecretaryBottomNavigation activeTab="menu" showInstallButton={false} onInstallPwa={noop} onTab={noop} /> : <BottomNavigation user={user} activeTab="menu" showInstallButton={false} onInstallPwa={noop} onTab={noop} />}
  {DRAWERS[vue]}
</div>);
