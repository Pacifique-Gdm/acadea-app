/** @type {import('tailwindcss').Config} */
export default {
  // Esthétique 5 : les classes dark: suivent le choix « Apparence » (html.dark), plus seulement l'appareil.
  darkMode: ["selector", "html.dark"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      colors: {
        ink: "#14213d",
        mint: "#2a9d8f",
        coral: "#e76f51",
      },
    },
  },
  plugins: [],
};
