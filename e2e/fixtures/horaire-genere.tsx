// Page d'essai locale (Pacifique, 01/01/2027) : un horaire VRAIMENT généré pour une école fictive réaliste (14 classes, 376 heures),
// montré par l'écran réel des Horaires. ?theme=sombre. « window.__fautes » : fautes trouvées par le contrôle écrit à part.
import { createRoot } from "react-dom/client";
import { StudySchedulesModule } from "../../src/modules/studies/StudySchedulesModule";
import { faultsOf, realisticSchool } from "../../src/modules/studies/scheduleGenerationCases";
import { DeterministicTimetableSolver, generationTimeLimit } from "../../src/modules/studies/timetableSolver";
import type { AppUser, School, SchoolYear } from "../../src/types";
import "../../src/styles.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";
import { startCoupureMots } from "../../src/utils/coupureMots";
startCoupureMots();

if (new URLSearchParams(location.search).get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const scope = { schoolId: "s", schoolYearId: "y", createdAt: "n", updatedAt: "n" };
const CLASSES: Record<string, string> = { "Mat-1": "1ère Maternelle", "Mat-2": "2ème Maternelle", "Pri-1": "1ère Primaire", "Pri-2": "2ème Primaire", "Pri-3": "3ème Primaire", "Pri-4": "4ème Primaire", "Pri-5": "5ème Primaire", "Pri-6": "6ème Primaire", "7e": "7ème CTEB", "8e": "8ème CTEB", "1H": "1ère Humanité", "2H": "2ème Humanité", "3H": "3ème Humanité", "4H": "4ème Humanité" };
const SUBJECTS: Record<string, string> = { math: "Mathématiques", francais: "Français", anglais: "Anglais", physique: "Physique", chimie: "Chimie", biologie: "Biologie", histoire: "Histoire", geographie: "Géographie", informatique: "Informatique", sport: "Éducation physique", religion: "Religion", 0: "Calcul", 1: "Lecture", 2: "Écriture", 3: "Éveil" };
const NAMES = ["Jean KABEYA", "Alice MBUYI", "Samuel NTUMBA", "Marie ILUNGA", "Paul KASONGO", "Ruth MUTOMBO", "David TSHIBANDA", "Esther KALALA", "Joseph MWAMBA", "Sarah NGALULA", "Pierre LUKUSA", "Grâce KAPINGA", "André MUKENDI", "Julie BIAYA", "Marc KANKU", "Rachel MUJINGA", "Luc KALONJI", "Anne TSHIALA", "Simon BADIBANGA", "Claire ODIA", "Félix KAZADI", "Nadine MASENGU", "Thomas MULUMBA", "Agnès NSENGA", "Robert KABONGO", "Judith MBOMBO", "Éric NKONGOLO", "Lydie KANYINDA", "Alain MPOYI", "Denise BAKAJIKA"];

const problem = realisticSchool(1), started = performance.now();
const result = new DeterministicTimetableSolver().solve(problem, { timeoutMs: generationTimeLimit(problem.assignments), maxBranches: 100_000 });
Object.assign(window, { __duree: Math.round(performance.now() - started), __cours: result.entries.length, __fautes: result.success ? faultsOf(problem, result.entries) : ["horaire non généré"] });
const teachers = [...new Set(problem.assignments.map((item) => item.teacherId))].map((id, index) => ({ ...scope, id, fullName: NAMES[index] ?? `Enseignant ${index + 1}`, userId: `u-${id}`, status: "active" }));
const classes = problem.classes!.map((item) => ({ ...scope, ...item, name: CLASSES[item.id.replace(/-0$/, "")] ?? item.id }));
const subjects = [...new Set(problem.assignments.map((item) => item.subjectId))].map((id) => ({ ...scope, id, name: SUBJECTS[id.split("-").at(-1)!] ?? "Cours", active: true }));
const timetable = { ...scope, id: "g1", version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true, persistenceState: "COMPLETE", generationMetadata: { sourceFingerprint: "essai" }, publishedBy: "d", publishedAt: "2026-09-07T08:00:00.000Z" };
const data = { teachers, classes, sourceClasses: classes, students: [], subjects, rooms: [], assignments: problem.assignments, titulars: [], availabilities: problem.availabilities, periods: problem.periods, timetables: [timetable],
  timetableEntries: result.entries.map((item) => ({ ...scope, ...item, id: `g1-${item.id}`, scheduleId: "g1" })), attendanceSettings: undefined, sectionScope: [], error: "", studentsReady: true, generationReady: true, schedulesReady: true, workflowReady: true, titularsReady: true, retry: () => undefined } as unknown as Parameters<typeof StudySchedulesModule>[0]["data"];
const school = { id: "s", name: "Complexe Scolaire Essai", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"], timeZone: "Africa/Kinshasa" } as unknown as School;
const year = { id: "y", name: "2026-2027", schoolId: "s", startsAt: "2026-09-07", endsAt: "2027-07-02" } as unknown as SchoolYear;
const user = { id: "etudes", role: "study_director", schoolId: "s", name: "Essai" } as unknown as AppUser;
createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-[#f6f8fb] px-3 py-5 sm:px-6"><StudySchedulesModule user={user} school={school} year={year} data={data} /></main>);
