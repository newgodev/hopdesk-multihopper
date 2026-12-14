import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-jetbrains)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        obsidian: "#07090d",
        surface: "#0d1118",
        panel: "#121824",
        borderSubtle: "#1f2a3d",
        hopper: {
          emerald: "#10b981",
          cyan: "#06b6d4",
          amber: "#f59e0b",
          violet: "#8b5cf6",
          rose: "#f43f5e",
        },
      },
      keyframes: {
        flowDash: {
          "0%": { strokeDashoffset: "24" },
          "100%": { strokeDashoffset: "0" },
        },
        pulseRing: {
          "0%, 100%": { opacity: "0.35", transform: "scale(1)" },
          "50%": { opacity: "0.85", transform: "scale(1.06)" },
        },
      },
      animation: {
        "flow-dash": "flowDash 1.2s linear infinite",
        "pulse-ring": "pulseRing 2.6s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
