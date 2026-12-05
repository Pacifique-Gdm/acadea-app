// Esthétique point 5 : applique l'apparence choisie (Clair / Sombre / Automatique) avant le premier affichage,
// pour éviter un éclair blanc. Même règle que src/utils/appearance.ts.
(function () {
  try {
    var choice = localStorage.getItem("acadea-apparence");
    var root = document.documentElement;
    var dark = choice === "dark" || (choice !== "light" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) root.classList.add("dark");
    if (choice === "light") root.classList.add("light");
    root.style.colorScheme = dark ? "dark" : "light";
  } catch (error) { /* stockage refusé : apparence de l'appareil */ }
})();
