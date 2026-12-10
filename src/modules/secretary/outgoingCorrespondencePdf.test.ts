import { describe, expect, it } from "vitest";
import type { Correspondence } from "./secretaryTypes";
import { OUTGOING_INSTITUTIONAL_UNDERLINE_STYLE, outgoingCorrespondencePdfSections } from "./outgoingCorrespondencePdf";

const occurrences = (source: string, value: string) => source.split(value).length - 1;

function correspondence(overrides: Partial<NonNullable<Correspondence["outgoing"]>> = {}): Correspondence {
  return {
    id: "correspondence-1",
    referenceNumber: "CS/SEC/0045/2026",
    direction: "outgoing",
    date: "2026-08-03",
    subject: "Objet administratif de test",
    sender: "Acadéa",
    recipient: "Direction provinciale",
    content: "Contenu du courrier",
    status: "draft",
    createdBy: "secretary-1",
    createdAt: "2026-08-03T10:00:00.000Z",
    updatedAt: "2026-08-03T10:00:00.000Z",
    schoolId: "school-1",
    schoolYearId: "year-1",
    outgoing: {
      correspondenceType: "administrative_letter",
      issuePlace: "Kinshasa",
      academicYearName: "2025-2026",
      authorName: "Secrétaire test",
      priority: "normal",
      confidentiality: "public",
      deliveryMode: "hand_delivery",
      recipient: { salutation: "mr", fullName: "Destinataire test" },
      salutation: "Monsieur,",
      introduction: "Introduction courte.",
      mainMessage: "Message principal.",
      conclusion: "Conclusion du courrier.",
      closingFormula: "Veuillez agréer nos salutations distinguées.",
      signer: {
        userId: "signer-1",
        fullName: "Charly Signature QA",
        functionTitle: "Secrétaire principal QA",
        signatureType: "handwritten_space",
        signatureRequired: true,
        stampRequired: false,
        signatureSpace: "medium",
      },
      announcedAttachments: [],
      copies: [],
      version: 1,
      ...overrides,
    },
  };
}

describe("PDF du courrier sortant — bloc de signature", () => {
  it("souligne uniquement les valeurs de l’objet et de la référence, jamais le lieu ni la date", () => {
    const html = outgoingCorrespondencePdfSections(correspondence()).join("");
    expect(html).toContain('Réf. : <span class="outgoing-institutional-underline"');
    expect(html).toContain(">CS/SEC/0045/2026</span>");
    expect(html).toContain("Kinshasa, le 3 août 2026");
    expect(html).not.toContain('>Kinshasa</span>');
    expect(html).toContain('<strong>Objet :</strong> <span class="outgoing-institutional-underline"');
    expect(html).toContain(">Objet administratif de test</span>");
    expect(html).not.toContain("<u>");
  });

  it("réutilise exactement le soulignement institutionnel du Destinataire", () => {
    const html = outgoingCorrespondencePdfSections(correspondence()).join("");
    expect(OUTGOING_INSTITUTIONAL_UNDERLINE_STYLE).toBe("padding:0 0 2px;line-height:1.45;border-bottom:1px solid #14213d");
    expect(occurrences(html, OUTGOING_INSTITUTIONAL_UNDERLINE_STYLE)).toBe(3);
    expect(occurrences(html, 'class="outgoing-institutional-underline"')).toBe(2);
    expect(occurrences(html, "display:inline-block")).toBe(2);
    expect(html).toContain(`width:50%;margin:10px 0 16px 50%;${OUTGOING_INSTITUTIONAL_UNDERLINE_STYLE};text-align:left`);
  });

  it("aligne le destinataire et la première ligne de chaque paragraphe sur le milieu réel", () => {
    const html = outgoingCorrespondencePdfSections(correspondence()).join("");
    expect(html).toContain('class="outgoing-correspondence-content" style="width:50%');
    expect(html).toContain("margin:10px 0 16px 50%");
    expect(html).toContain("border-bottom:1px solid #14213d");
    expect(html).toContain('class="secretary-pdf-main-text outgoing-correspondence-paragraph"');
    expect(html).toContain("text-align:justify");
    expect(html).toContain("text-justify:inter-word");
    expect(html).toContain("text-indent:50%");
    expect(html).not.toContain("line-height:1.15");
    expect(html).toContain("margin:0 0 8pt");
  });

  it.each(["Monsieur,", "Madame,", "Madame, Monsieur,"])("place uniquement la formule %s au milieu de la zone utile", (salutation) => {
    const html = outgoingCorrespondencePdfSections(correspondence({ salutation })).join("");
    expect(html).toContain(`class="secretary-pdf-main-text outgoing-correspondence-salutation" style="margin:18px 0 8pt 50%;break-after:avoid">${salutation}</p>`);
    expect(occurrences(html, "margin:18px 0 8pt 50%")).toBe(1);
    expect(occurrences(html, "text-indent:50%")).toBe(4);
  });

  it("applique un espacement réel de 8 pt après chaque paragraphe sans ligne vide", () => {
    const html = outgoingCorrespondencePdfSections(correspondence({ details: "Détails.", justification: "Justification.", expectedFollowUp: "Suite." })).join("");
    expect(occurrences(html, "margin:0 0 8pt")).toBe(7);
    expect(html).not.toContain("<br /><br />");
  });

  it("omet proprement la référence lorsqu’elle est absente", () => {
    const html = outgoingCorrespondencePdfSections({ ...correspondence(), referenceNumber: "" }).join("");
    expect(html).not.toContain("Réf. :");
    expect(html).not.toContain('class="outgoing-institutional-underline"></span>');
    expect(html).toContain("Kinshasa, le 3 août 2026");
  });

  it("génère un seul espace manuscrit suivi du nom puis de la fonction", () => {
    const html = outgoingCorrespondencePdfSections(correspondence()).join("");

    expect(occurrences(html, 'class="outgoing-signature-block"')).toBe(1);
    expect(occurrences(html, 'class="outgoing-signature-space"')).toBe(1);
    expect(occurrences(html, "Charly Signature QA")).toBe(1);
    expect(occurrences(html, "Secrétaire principal QA")).toBe(1);
    expect(html).toContain(
      '<strong class="outgoing-signatory-name">Charly Signature QA</strong>\n        <span class="outgoing-signatory-function">Secrétaire principal QA</span>',
    );
    expect(html).not.toContain('class="signature-row"');
  });

  it("conserve un nom et une fonction longs sans créer un second bloc", () => {
    const fullName = "Charly Nom du signataire particulièrement long pour vérification";
    const functionTitle = "Secrétaire général chargé de l’administration scolaire et des relations institutionnelles";
    const html = outgoingCorrespondencePdfSections(correspondence({ signer: {
      userId: "signer-1", fullName, functionTitle, signatureType: "handwritten_space",
      signatureRequired: true, stampRequired: false, signatureSpace: "large",
    } })).join("");

    expect(occurrences(html, fullName)).toBe(1);
    expect(occurrences(html, functionTitle)).toBe(1);
    expect(occurrences(html, 'class="outgoing-signature-space"')).toBe(1);
  });

  it("ne transforme pas un ancien visa en deuxième zone de signature", () => {
    const html = outgoingCorrespondencePdfSections(correspondence({
      visa: { required: true, mention: "Vu et approuvé", personName: "Ancien responsable", functionTitle: "Direction" },
    })).join("");

    expect(html).toContain('class="outgoing-visa-note"');
    expect(html).toContain("Ancien responsable");
    expect(occurrences(html, 'class="outgoing-signature-block"')).toBe(1);
    expect(occurrences(html, 'class="outgoing-signature-space"')).toBe(1);
  });

  it("conserve un seul bloc avec un courrier de plusieurs paragraphes", () => {
    const longText = Array.from({ length: 30 }, (_, index) => `Paragraphe administratif ${index + 1}.`).join("\n");
    const html = outgoingCorrespondencePdfSections(correspondence({ mainMessage: longText })).join("");

    expect(html).toContain("Paragraphe administratif 30.");
    expect(occurrences(html, 'class="outgoing-signature-block"')).toBe(1);
    expect(occurrences(html, 'class="outgoing-signature-space"')).toBe(1);
  });
});
