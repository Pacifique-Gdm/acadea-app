export function InstallPwaNavButton({ onInstall }: { onInstall: () => void }) {
  return (
    <button
      onClick={onInstall}
      className="mobile-bottom-navigation__item text-mint hover:bg-mint/10 hover:text-mint"
      type="button"
      aria-label="Installer Acadéa"
      data-install-pwa
    >
      <span className="text-lg leading-none" aria-hidden="true">📲</span>
      {/* « Installer Acadéa » quand il tient ; sinon « Acadéa » passe à la ligne, entièrement masquée : jamais de texte coupé ni sur deux lignes. */}
      <span className="flex h-[1.5em] w-full min-w-0 flex-wrap justify-center gap-x-[0.25em] overflow-hidden whitespace-nowrap leading-[1.5]" aria-hidden="true" data-install-label>
        <span>Installer</span>
        <span>Acadéa</span>
      </span>
    </button>
  );
}
