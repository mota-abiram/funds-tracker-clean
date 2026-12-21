/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'League Spartan'", "sans-serif"],
      },
      colors: {
        // ExampleAgency brand palette
        brand: {
          DEFAULT: "#ffc61a",
          soft: "#ffc61a40",
          faint: "#ffc61a20",
          tint: "#ffc61a15",
        },
        ink: "#000000",
        off: "#f5f5f5",
        line: "#e5e5e5",
        muted: "#999999",
        sub: "#666666",
        danger: {
          DEFAULT: "#ff0000",
          hover: "#cc0000",
        },
        // Meta platform identity. Meta's literal #1877f2 only reaches 4.23:1
        // with white text — below the 4.5:1 AA floor for small text like a
        // badge — so this steps one shade darker to 5.39:1.
        meta: {
          DEFAULT: "#0064e0",
          hover: "#0052b8",
        },
      },
      letterSpacing: {
        // Keyed to the design system's letter-spacing scale (in em)
        1: "0.01em",
        2: "0.02em",
        3: "0.03em",
        4: "0.04em",
        6: "0.06em",
        8: "0.08em",
        10: "0.1em",
        12: "0.12em",
      },
      borderWidth: {
        1.5: "1.5px",
      },
    },
  },
  plugins: [],
}
