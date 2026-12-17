import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import affichageLateral from "./postcss.affichageLateral.js";

export default {
  plugins: [
    tailwindcss(),
    // Lot 5 : à l'horizontale (600 à 1023 px), les styles de l'ordinateur s'appliquent (voir le fichier).
    affichageLateral(),
    autoprefixer(),
  ],
};
