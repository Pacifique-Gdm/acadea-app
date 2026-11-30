import { createRoot } from "react-dom/client";
import { FeeAllocationEntry } from "../../src/modules/menu/FeeAllocationDrawer";
import type { AppUser, School } from "../../src/types";
import "../../src/styles.css";

/** Page d'essai locale « Modèle ECP », version 3 (aucune donnée réelle, rien n'est envoyé) : le vrai écran « Répartition
 * des frais » ; les réponses du serveur sont fournies par la capture (données fictives calculées par le vrai code serveur). */
const user = { id: "admin", uid: "admin", role: "school_admin", schoolId: "school", name: "Administrateur fictif", email: "" } as unknown as AppUser;
const school = { id: "school", name: "École fictive", activeSchoolYearId: "year" } as unknown as School;
createRoot(document.getElementById("root")!).render(<div className="p-4"><FeeAllocationEntry user={user} schools={[school]} /></div>);
