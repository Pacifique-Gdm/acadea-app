// Bouton retour du téléphone (Android et geste de retour), 8/12/2026 : il fait la même chose que la croix ✕.
//
// Un seul mécanisme pour toute l'application : une pile des éléments ouverts. Le retour appelle la fonction de la
// croix de l'élément du dessus (confirmation comprise). Pile vide = Accueil : « Appuyez encore une fois pour quitter ».
//
// Historique du navigateur : au premier geste, quelques étapes identiques sont posées, une seule fois. Après chaque
// retour, l'application remonte sur la dernière. Fermer par la croix ne touche pas à l'historique : aucune étape vide.
// Aucune étape n'est ajoutée sans geste : Chrome Android ignore ces étapes-là et quitterait l'application.
import { createContext, useContext, useLayoutEffect, useRef } from "react";

/** Onglet sous une fiche, fiche sous un tiroir ou une fenêtre ; au même niveau, le dernier ouvert est au-dessus. */
export type PhoneBackLevel = "onglet" | "fiche" | "fenetre";
const LEVELS: Record<PhoneBackLevel, number> = { onglet: 0, fiche: 1, fenetre: 2 };

export type PhoneBackItem = {
  level: PhoneBackLevel;
  /** La fonction de la croix. */
  close: () => void;
  /** Vrai si du texte saisi serait perdu sans que `close` pose elle-même la question. */
  losesInput?: () => boolean;
};

export type PhoneBackNotice = { quitting: boolean; question: (() => void) | null };

/** Étapes posées au-dessus de la première : des appuis très rapides n'en sortent pas. */
export const TOP_STEP = 3;
/** Durée du message « Appuyez encore une fois pour quitter Acadéa ». */
export const QUIT_DELAY_MS = 3000;
const STEP_KEY = "acadeaRetour";

export type PhoneBackWindow = {
  history: Pick<History, "state" | "pushState" | "replaceState" | "go">;
  setTimeout: (callback: () => void, delay: number) => unknown;
  clearTimeout: (timer: never) => void;
};

function stepOf(state: unknown): number | undefined {
  const step = (state as Record<string, unknown> | null)?.[STEP_KEY];
  return typeof step === "number" ? step : undefined;
}

export function createPhoneBack(win: PhoneBackWindow) {
  const items: PhoneBackItem[] = [];
  const listeners = new Set<() => void>();
  let notice: PhoneBackNotice = { quitting: false, question: null };
  // Après un rechargement, les étapes déjà posées sont reprises.
  let step = stepOf(win.history.state);
  let address: string | undefined;
  /** Descente demandée par l'application vers la première étape : ce n'est pas un appui. */
  let goingDown = false;
  let timer: unknown;
  let leaving: (() => void) | null = null;
  /** Vrai pendant « Abandonner » : la personne a déjà répondu, aucune deuxième question. */
  let answered = false;

  function setNotice(next: Partial<PhoneBackNotice>) {
    notice = { ...notice, ...next };
    listeners.forEach((listener) => listener());
  }

  function goTop() {
    if (step !== undefined && step < TOP_STEP) win.history.go(TOP_STEP - step);
  }

  function goBase() {
    if (!step) return;
    goingDown = true;
    win.history.go(-step);
  }

  function stopQuitting() {
    if (!notice.quitting) return;
    win.clearTimeout(timer as never);
    setNotice({ quitting: false });
    if (!goingDown) goTop();
  }

  function topItem() {
    return items.reduce<PhoneBackItem | undefined>((top, item) => !top || LEVELS[item.level] >= LEVELS[top.level] ? item : top, undefined);
  }

  function press() {
    const item = topItem();
    if (!item) {
      setNotice({ quitting: true });
      timer = win.setTimeout(stopQuitting, QUIT_DELAY_MS);
      goBase();
      return;
    }
    goTop();
    requestClose(item);
  }

  /** Fermeture demandée par la croix ou par le retour : une seule question, seulement si du texte serait perdu. */
  function requestClose(item: Pick<PhoneBackItem, "close" | "losesInput">) {
    if (!answered && item.losesInput?.()) setNotice({ question: () => item.close() });
    else item.close();
  }

  goTop();

  return {
    /** Geste de la personne : pose les étapes la première fois ; annule « quitter » si elle continue à travailler. */
    gesture() {
      if (step === undefined) {
        win.history.replaceState({ [STEP_KEY]: 0 }, "");
        for (let next = 1; next <= TOP_STEP; next += 1) win.history.pushState({ [STEP_KEY]: next }, "");
        step = TOP_STEP;
      }
      stopQuitting();
    },
    onPopState(state: unknown) {
      const next = stepOf(state);
      if (next === undefined) return;
      const previous = step ?? next;
      step = next;
      if (address !== undefined) win.history.replaceState(win.history.state, "", address);
      if (goingDown && next === 0) {
        goingDown = false;
        if (leaving) leaving();
        else if (!notice.quitting) goTop();
        return;
      }
      goingDown = false;
      if (leaving) { goBase(); return; }
      if (notice.quitting) { if (next > 0) goBase(); return; }
      if (next < previous) press();
      else goTop();
    },
    /** Change l'adresse affichée sans ajouter d'étape : le retour ne rouvre jamais l'écran d'un compte précédent. */
    setAddress(next: string) {
      address = next;
      win.history.replaceState(win.history.state, "", next);
    },
    /** Avant de recharger la page (déconnexion) : redescend pour que les étapes de l'ancien compte disparaissent. */
    leaveSteps(): Promise<void> {
      if (!step) return Promise.resolve();
      return new Promise((resolve) => {
        const done = () => {
          if (leaving !== done) return;
          leaving = null;
          // La page rechargée repart de zéro : sans cela, elle remonterait vers les étapes de l'ancien compte.
          step = undefined;
          win.history.replaceState(null, "");
          resolve();
        };
        leaving = done;
        win.setTimeout(done, 500);
        goBase();
      });
    },
    register(item: PhoneBackItem) {
      items.push(item);
      stopQuitting();
      return () => {
        const index = items.indexOf(item);
        if (index >= 0) items.splice(index, 1);
      };
    },
    requestClose,
    answer(abandon: boolean) {
      const proceed = notice.question;
      setNotice({ question: null });
      if (!abandon || !proceed) return;
      answered = true;
      try { proceed(); } finally { answered = false; }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getNotice: () => notice,
  };
}

const noWindow: PhoneBackWindow = {
  history: { state: null, pushState: () => undefined, replaceState: () => undefined, go: () => undefined },
  setTimeout: () => 0,
  clearTimeout: () => undefined,
};
export const phoneBack = createPhoneBack(typeof window === "undefined" || !window.history ? noWindow : {
  history: window.history,
  setTimeout: (callback, delay) => window.setTimeout(callback, delay),
  clearTimeout: (timer) => window.clearTimeout(timer),
});

/** Faux dans un onglet gardé en mémoire mais caché : il ne doit jamais capter le retour. */
export const PhoneBackVisibleContext = createContext(true);

/**
 * Tant que `active` est vrai, le retour du téléphone ferme avec `close`. Rend la fonction à donner à la croix :
 * elle pose la même question « Abandonner la saisie ? » que le retour quand `losesInput` est vrai.
 */
export function usePhoneBack(active: boolean, close: () => void, level: PhoneBackLevel = "fenetre", losesInput?: () => boolean) {
  const visible = useContext(PhoneBackVisibleContext);
  const latest = useRef({ close, losesInput });
  useLayoutEffect(() => { latest.current = { close, losesInput }; });
  useLayoutEffect(() => active && visible ? phoneBack.register({
    level,
    close: () => latest.current.close(),
    losesInput: () => latest.current.losesInput?.() ?? false,
  }) : undefined, [active, visible, level]);
  return () => phoneBack.requestClose({ close, losesInput });
}
