import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { PersistenceNotice } from "./components/layout/PersistenceNotice";
import { InstallPwaProvider } from "./components/pwa/InstallPwaProvider";
import PwaUpdatePrompt from "./PwaUpdatePrompt";
import { registerServiceWorker } from "./pwa";
import { startMoneyLayout } from "./utils/moneyLayout";
import { AcadeaSplash } from "./components/ui/AcadeaSplash";
import { initAppearance } from "./utils/appearance";
import { PhoneBackHost } from "./components/layout/PhoneBackHost";
import "./styles.css";
import "./styles/lot2-fenetres.css";
import "./styles/paysage.css";

// Esthétique 5 : apparence Clair / Sombre / Automatique (choix gardé sur l'appareil).
initAppearance();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <>
      {/* Lot 12 : un écran chargé à la demande affiche ce message le temps de son premier chargement. */}
      <Suspense fallback={<AcadeaSplash />}>
        <InstallPwaProvider>
          <App />
        </InstallPwaProvider>
      </Suspense>
      <PersistenceNotice />
      <PwaUpdatePrompt />
      <PhoneBackHost />
    </>
  </StrictMode>,
);

registerServiceWorker();
// Esthétique 3 : montants alignés à droite et jamais coupés (présentation seulement).
startMoneyLayout();
