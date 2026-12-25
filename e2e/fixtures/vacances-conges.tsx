// Page d'essai locale (25/12/2026) : « Vacances et congés ». Écran réel, données fictives ; l'essai répond à la place du serveur
// avec le VRAI code du serveur sur une base en mémoire. ?theme=clair|sombre
import { createRoot } from "react-dom/client";
import { SchoolLeaveDrawer } from "../../src/modules/leave/SchoolLeaveDrawer";
import type { School } from "../../src/types";
import "../../src/styles.css";

if (new URLSearchParams(location.search).get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const school = { id: "a", name: "Complexe Scolaire Essai", timeZone: "Africa/Kinshasa" } as unknown as School;
createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-[#f6f8fb]"><SchoolLeaveDrawer school={school} onClose={() => { document.title = "ferme"; }} /></main>);
