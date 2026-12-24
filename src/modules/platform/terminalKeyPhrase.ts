import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";

/** Phrase à taper à la main avant de remplacer la clé d'un appareil (demande de Pacifique, 24/12/2026). */
export const NEW_KEY_PHRASE = "GÉNÉRER UNE NOUVELLE CLÉ";

/** Vrai si la phrase est entière et sans faute ; accents, majuscules et espaces autour ne comptent pas. */
export const newKeyPhraseMatches = (typed: string) => confirmationMatches(typed.trim().toUpperCase(), NEW_KEY_PHRASE);

/** Vrai pour un texte collé, déposé ou rempli tout seul : la phrase se tape à la main. */
export const notTyped = (inputType?: string) => ["insertFromPaste", "insertFromDrop", "insertFromYank", "insertReplacementText"].includes(inputType ?? "");
