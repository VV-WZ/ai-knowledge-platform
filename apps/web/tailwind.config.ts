import type { Config } from "tailwindcss";

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./features/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: token("ink"),
          soft: token("muted"),
          faint: token("faint"),
        },
        paper: {
          DEFAULT: token("paper"),
          card: token("surface"),
          hover: token("surface-hover"),
          line: token("line"),
          strong: token("line-strong"),
        },
        surface: {
          DEFAULT: token("surface"),
          hover: token("surface-hover"),
        },
        muted: token("muted"),
        faint: token("faint"),
        line: {
          DEFAULT: token("line"),
          strong: token("line-strong"),
        },
        signal: token("signal"),
        amber: token("amber"),
        cinnabar: token("cinnabar"),
        iris: token("iris"),
        sage: token("sage"),
        chart: {
          1: token("chart-1"),
          2: token("chart-2"),
          3: token("chart-3"),
          4: token("chart-4"),
          5: token("chart-5"),
          6: token("chart-6"),
          7: token("chart-7"),
        },
      },
      fontFamily: {
        sans: ["var(--font-cn-body)"],
        display: ["var(--font-cn-display)"],
        latin: ["var(--font-latn)"],
        mono: ["var(--font-mono)"],
      },
      fontSize: {
        h1: ["32px", { lineHeight: "40px", fontWeight: "600" }],
        h2: ["24px", { lineHeight: "32px", fontWeight: "600" }],
        h3: ["20px", { lineHeight: "28px", fontWeight: "600" }],
        body: ["15px", { lineHeight: "25px" }],
        small: ["13px", { lineHeight: "20px" }],
        caption: ["12px", { lineHeight: "18px" }],
      },
      borderRadius: {
        xs: "4px",
        sm: "8px",
        md: "12px",
        lg: "16px",
        xl: "20px",
      },
      boxShadow: {
        subtle: "0 1px 2px rgb(16 24 38 / 0.06)",
        pop: "0 8px 24px rgb(16 24 38 / 0.12)",
        modal: "0 24px 48px rgb(16 24 38 / 0.2)",
      },
      transitionTimingFunction: {
        signal: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
      transitionDuration: {
        120: "120ms",
        180: "180ms",
        260: "260ms",
        380: "380ms",
      },
      keyframes: {
        shimmer: {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(100%)" },
        },
        fadeIn: {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        lensIn: {
          "0%": { opacity: "0", transform: "translateY(4px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        slideIn: {
          "0%": { opacity: "0", transform: "translateX(12px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
      },
      animation: {
        shimmer: "shimmer 1.6s linear infinite",
        "fade-in": "fadeIn 180ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        "lens-in": "lensIn 260ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        "slide-in": "slideIn 180ms cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
