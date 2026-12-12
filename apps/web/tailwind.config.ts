import type { Config } from "tailwindcss";

const token = (name: string) => `rgb(var(--${name}-rgb) / <alpha-value>)`;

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
          subtle: token("surface-subtle"),
        },
        muted: token("muted"),
        faint: token("faint"),
        line: {
          DEFAULT: token("line"),
          strong: token("line-strong"),
        },
        primary: {
          DEFAULT: token("primary"),
          strong: token("primary-strong"),
          soft: token("primary-soft"),
        },
        success: token("success"),
        warning: token("warning"),
        danger: token("danger"),
        info: token("info"),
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
        display: ["34px", { lineHeight: "46px" }],
        h1: ["32px", { lineHeight: "44px" }],
        h2: ["24px", { lineHeight: "34px" }],
        h3: ["20px", { lineHeight: "30px" }],
        body: ["15px", { lineHeight: "26px" }],
        reader: ["16px", { lineHeight: "28px" }],
        small: ["13px", { lineHeight: "21px" }],
        caption: ["12px", { lineHeight: "19px" }],
        micro: ["11px", { lineHeight: "17px" }],
      },
      borderRadius: {
        xs: "6px",
        sm: "8px",
        md: "12px",
        lg: "16px",
        xl: "20px",
        "2xl": "24px",
      },
      boxShadow: {
        subtle: "0 1px 2px rgb(15 23 42 / 0.04), 0 1px 3px rgb(15 23 42 / 0.06)",
        card: "0 1px 2px rgb(15 23 42 / 0.04), 0 8px 24px -16px rgb(15 23 42 / 0.18)",
        pop: "0 12px 32px -12px rgb(15 23 42 / 0.22)",
        modal: "0 24px 64px -16px rgb(15 23 42 / 0.32)",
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
        popIn: {
          "0%": { opacity: "0", transform: "translateY(4px) scale(0.985)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
      },
      animation: {
        shimmer: "shimmer 1.6s linear infinite",
        "fade-in": "fadeIn 180ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        "lens-in": "lensIn 260ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        "slide-in": "slideIn 180ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        "pop-in": "popIn 140ms cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
