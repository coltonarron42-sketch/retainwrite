import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        rw: {
          ink: "var(--rw-ink)",
          paper: "var(--rw-paper)",
          teal: "var(--rw-teal)",
          sky: "var(--rw-sky)",
          mist: "var(--rw-mist)",
        },
        // PLAN.md 8.1 Editorial-Warm palette.
        ds: {
          page: "var(--ds-page)",
          surface: "var(--ds-surface)",
          ink: "var(--ds-ink)",
          muted: "var(--ds-muted)",
          faint: "var(--ds-faint)",
          band: "var(--ds-band)",
          accent: "var(--ds-accent)",
          "accent-hover": "var(--ds-accent-hover)",
          sage: "var(--ds-sage)",
          amber: "var(--ds-amber)",
          error: "var(--ds-error)",
          border: "var(--ds-border)",
          dark: "var(--ds-dark)",
          "on-dark": "var(--ds-on-dark)",
          "on-dark-muted": "var(--ds-on-dark-muted)",
          "sage-ink": "var(--ds-sage-ink)",
          "amber-ink": "var(--ds-amber-ink)",
          "accent-wash": "var(--ds-accent-wash)",
          "amber-wash": "var(--ds-amber-wash)",
          "sage-wash": "var(--ds-sage-wash)",
          "on-ink-muted": "var(--ds-on-ink-muted)",
          "on-ink": "var(--ds-on-ink)",
          "attention-on-ink": "var(--ds-attention-on-ink)",
        },
      },
      boxShadow: {
        "ds-button": "none",
        "ds-card": "none",
      },
      borderRadius: {
        card: "10px",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "ui-serif", "Georgia", "serif"],
        "ds-sans": ["var(--font-ds-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        "ds-mono": ["var(--font-ds-mono)", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
