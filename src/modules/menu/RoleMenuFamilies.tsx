// Menu en familles pour TOUS les rôles (14/12/2026), sur le modèle du Menu de l'Administrateur :
// titre « Menu » + phrase, recherche, familles qui s'ouvrent et se ferment, Déconnexion juste après la dernière famille.
// Mêmes outils, mêmes noms, mêmes droits qu'avant : seule la place change. Une phrase sous chaque outil.
import type { ReactNode } from "react";
import { Baby, Banknote, Building2, ChartPie, CircleUserRound, GraduationCap, KeyRound, Megaphone, SunMoon, UsersRound, Wallet, type LucideIcon } from "lucide-react";
import { MenuFamilies, type MenuFamily, type MenuTool, type MenuToolTrigger } from "../../components/ui/MenuFamilies";
import { LogoutButton } from "../../components/ui/LogoutButton";
import { AppearanceSettings } from "../../components/ui/AppearanceSettings";
import { OwnPasswordEntry } from "../../components/account/OwnPasswordEntry";
import { OwnPayrollEntry, ownPayrollVisible } from "../../components/personnel/OwnPayrollEntry";
import { StaffChildrenEntry } from "../../components/personnel/StaffChildrenContent";
import { FEE_ALLOCATION_MENU_DESCRIPTION, FeeAllocationEntry } from "./FeeAllocationDrawer";
import type { AppUser, School } from "../../types";

/** Les six familles, toujours dans cet ordre et avec ces couleurs (comme l'Administrateur). */
const FAMILY_LOOK: Record<string, { title: string; icon: LucideIcon; colorClass: string }> = {
  ecole: { title: "École et organisation", icon: Building2, colorClass: "bg-ink" },
  personnes: { title: "Personnes", icon: UsersRound, colorClass: "bg-blue-600" },
  argent: { title: "Argent", icon: Wallet, colorClass: "bg-mint" },
  pedagogie: { title: "Pédagogie", icon: GraduationCap, colorClass: "bg-violet-600" },
  communication: { title: "Communication et suivi", icon: Megaphone, colorClass: "bg-coral" },
  moi: { title: "Mon espace", icon: CircleUserRound, colorClass: "bg-slate-500" },
};

export type RoleFamilyId = keyof typeof FAMILY_LOOK;

/** Une famille : titre, icône et couleur communs ; `title` seulement pour un nom propre au rôle (ex. « Mes enfants »). */
export function roleFamily(id: RoleFamilyId, subtitle: string, tools: MenuTool[], title?: string): MenuFamily {
  const look = FAMILY_LOOK[id];
  return { id, title: title ?? look.title, subtitle, icon: look.icon, colorClass: look.colorClass, tools };
}

/** « Répartition des frais », seulement si elle est visible pour cette personne (sinon l'outil n'est pas compté). */
export function feeAllocationTool(visible: boolean, render: (trigger: MenuToolTrigger) => ReactNode): MenuTool[] {
  return visible ? [{ key: "feeAllocation", title: "Répartition des frais", description: FEE_ALLOCATION_MENU_DESCRIPTION, icon: ChartPie, cardProps: { "aria-label": "Répartition des frais" }, render }] : [];
}

export function schoolFeeAllocationTool(user: AppUser, school: School, visible: boolean): MenuTool[] {
  return feeAllocationTool(visible, (trigger) => <FeeAllocationEntry user={user} schools={[school]} trigger={trigger} />);
}

/** Famille « Mon espace » : Salaire / Prime, Enfants, Changer mon mot de passe, puis Apparence (juste avant Déconnexion). */
export function myOwnSpaceFamily({ user, school, staffChildren = false, before = [] }: { user: AppUser; school?: School; staffChildren?: boolean; before?: MenuTool[] }): MenuFamily {
  return roleFamily("moi", "Ce qui vous concerne personnellement.", [
    ...before,
    ...(school && ownPayrollVisible(user, school) ? [{ key: "ownPayroll", title: "Salaire / Prime", description: "Mes paiements.", icon: Banknote, render: (trigger: MenuToolTrigger) => <OwnPayrollEntry user={user} school={school} trigger={trigger} /> }] : []),
    ...(school && staffChildren ? [{ key: "staffChildren", title: "Enfants", description: "Enfants à votre charge dans cet établissement.", icon: Baby, cardProps: { "data-staff-children-entry": "" }, render: (trigger: MenuToolTrigger) => <StaffChildrenEntry school={school} trigger={trigger} /> }] : []),
    { key: "ownPassword", title: "Changer mon mot de passe", description: "Mot de passe actuel, puis le nouveau deux fois.", icon: KeyRound, keywords: "mot de passe password", cardProps: { "data-own-password-entry": "" }, render: (trigger: MenuToolTrigger) => <OwnPasswordEntry email={user.email} trigger={trigger} /> },
    { key: "appearance", title: "Apparence", description: "Clair, sombre ou automatique.", icon: SunMoon, keywords: "mode sombre clair theme", cardProps: { "data-appearance-entry": "" }, render: (trigger: MenuToolTrigger) => <AppearanceSettings trigger={trigger} /> },
  ]);
}

/** Écran « Menu » d'un rôle : `top` (ex. notifications) au-dessus du titre, `notices` sous le titre, `children` (tiroirs) après. */
export function RoleMenuFamilies({ role, families, onLogout, ready, top, notices, children }: { role: string; families: MenuFamily[]; onLogout: () => void; ready?: boolean; top?: ReactNode; notices?: ReactNode; children?: ReactNode }) {
  return <section className="grid min-w-0 content-start gap-3" data-role-menu-families={role}>
    {top}
    <div className="min-w-0" data-role-menu-title>
      <h1 className="break-words text-xl font-bold leading-tight text-ink lg:text-[22px]">Menu</h1>
      <p className="mt-0.5 break-words text-[13px] text-slate-500">Tous vos outils, rangés par famille.</p>
    </div>
    {notices}
    <MenuFamilies families={families.filter((family) => family.tools.length > 0)} ready={ready} footer={
      <div className="mt-2 border-t border-slate-200 pt-4">
        <LogoutButton onClick={onLogout} />
      </div>
    } />
    {children}
  </section>;
}
