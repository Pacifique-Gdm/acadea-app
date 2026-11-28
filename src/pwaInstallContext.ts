import { createContext, useContext } from "react";

export type InstallPwaState = { showInstallButton: boolean; installPwa: () => void };

export const InstallPwaContext = createContext<InstallPwaState>({ showInstallButton: false, installPwa: () => undefined });

export function useInstallPwa() {
  return useContext(InstallPwaContext);
}
