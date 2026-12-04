// Petit lot 1.53.4 : justifications cachées sans photo, partage par cases à cocher (plusieurs lignes à la fois),
// seul le nom souligné dans l'arbre, « 1 % » jamais coupé dans « regroupe : … ».
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const styles = read("../../styles.css");
const drawer = read("./FeeAllocationDrawer.tsx");
const sharing = read("./FeeAllocationSharing.tsx");
const catalog = read("./RubricCatalogPanel.tsx");
const service = read("../../services/feeAllocation.ts");
const justifications = read("../../components/AllocationJustifications.tsx");
const activation = read("./FeeAllocationActivation.tsx");

describe("Répartition des frais 1.53.4", () => {
  it("« Voir les justifications » : rien du tout s'il n'y a aucune photo", () => {
    expect(justifications).toContain("useEffect(() => { void refresh(); }, [headerRefresh, refreshToken]);");
    expect(justifications).toContain("if (!result || !result.rows.some((row) => row.hasPhoto)) return null;");
  });
  it("Partager : cases à cocher sur toutes les rubriques de l'année, plusieurs lignes envoyées en une fois", () => {
    expect(catalog).toContain("rubrics={sorted}");
    expect(sharing).toContain('<input type="checkbox" checked={selected.includes(key)}');
    expect(sharing).toContain("data-share-pick={key}");
    expect(sharing).toContain("(cochez une ou plusieurs lignes)");
    expect(sharing).toContain("La personne ne voit que les lignes cochées.");
    expect(sharing).toContain("await setRubricShares(schoolId, shares.revision, targets,");
    expect(sharing).toContain("Cochez au moins une rubrique ou une ligne à partager.");
    expect(service).toContain('allocationRequest<');
    expect(service).toContain("export const setRubricShares");
    expect(service).toMatch(/"set-rubric-share", \{[^}]*targets \}/);
  });
  it("arbre : seul le nom est souligné, pas l'espace après la flèche", () => {
    expect(drawer).toContain("<span data-tree-name>");
    expect(styles).toContain("[data-allocation-table] tr[data-sub-rubric-row] > td:first-child { text-decoration-line: none; }");
    expect(styles).toContain('[data-allocation-table] tr[data-sub-rubric-row][role="button"] [data-tree-name] { text-decoration-line: underline; }');
  });
  it("« regroupe : … » : espace insécable avant « % »", () => {
    expect(drawer).toContain('sub.tree.merged.replace(/ %/g, "\\u00a0%")');
  });
  it("légende sous le tableau : flèches dessinées ; plus de bouton rond « Actualiser » à côté de « Active »", () => {
    expect(drawer).toContain("<TreeArrowName text={SUB_LINES_LEGEND} />");
    expect(drawer).toContain("<TreeArrowName text={CHILD_LINES_LEGEND} />");
    expect(activation).not.toContain("RefreshCw");
    expect(activation).not.toContain('title="Actualiser"');
  });
});
