/**
 * Tailwind v4 legacy config (loaded by `@config` in src/index.css).
 *
 * The `theme.extend` below is OrkaOS DS V2's `dist/tailwind.preset.js`
 * (DS 2.5.1), translated to ESM by hand rather than used via `presets:`.
 * Every value is a CSS variable from src/styles/orkaos-v2/tokens.css, so
 * dark mode and Accessibility mode re-colour utilities automatically.
 * (Phase 11 removed the pre-redesign `gray.*` / `brand.blue…` remaps.)
 *
 * @type {import('tailwindcss').Config}
 */
export default {
  // Preset selector. themeContext.jsx sets both `data-theme` and the `dark`
  // class; Tailwind v4 compiles this to `&:is([data-theme="dark"] *)`.
  darkMode: ["class", '[data-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          // DS V2 preset
          DEFAULT: "var(--brand)",
          hover: "var(--brand-hover)",
          active: "var(--brand-active)",
          text: "var(--brand-text)",
          subtle: "var(--brand-subtle)",
          border: "var(--brand-border)",
        },
        ink: {
          2: "var(--text-secondary)",
          3: "var(--text-tertiary)",
          DEFAULT: "var(--text-primary)",
          disabled: "var(--text-disabled)",
        },
        canvas: "var(--bg-canvas)",
        well: "var(--bg-well)",
        surface: {
          DEFAULT: "var(--bg-surface)",
          raised: "var(--bg-surface-raised)",
          sunken: "var(--bg-surface-sunken)",
          subtle: "var(--bg-subtle)",
          muted: "var(--bg-muted)",
        },
        line: {
          subtle: "var(--border-subtle)",
          DEFAULT: "var(--border-default)",
          strong: "var(--border-strong)",
        },
        success: {
          DEFAULT: "var(--success-solid)",
          text: "var(--success-text)",
          subtle: "var(--success-subtle)",
          border: "var(--success-border)",
        },
        warning: {
          DEFAULT: "var(--warning-solid)",
          text: "var(--warning-text)",
          subtle: "var(--warning-subtle)",
          border: "var(--warning-border)",
        },
        error: {
          DEFAULT: "var(--error-solid)",
          text: "var(--error-text)",
          subtle: "var(--error-subtle)",
          border: "var(--error-border)",
        },
        family: {
          people: "var(--fam-people)",
          work: "var(--fam-work)",
          knowledge: "var(--fam-knowledge)",
          growth: "var(--fam-growth)",
          insight: "var(--fam-insight)",
        },
        team: {
          pink: "var(--ok-team-pink)",
          orange: "var(--ok-team-orange)",
          sky: "var(--ok-team-sky)",
          green: "var(--ok-team-green)",
          violet: "var(--ok-team-violet)",
          teal: "var(--ok-team-teal)",
          indigo: "var(--ok-team-indigo)",
          amber: "var(--ok-team-amber)",
        },
        series: {
          1: "var(--c1)", 2: "var(--c2)", 3: "var(--c3)", 4: "var(--c4)",
          5: "var(--c5)", 6: "var(--c6)", 7: "var(--c7)", 8: "var(--c8)",
        },
        orka: {
          50: "var(--orka-blue-50)", 100: "var(--orka-blue-100)", 200: "var(--orka-blue-200)",
          300: "var(--orka-blue-300)", 400: "var(--orka-blue-400)", 500: "var(--orka-blue-500)",
          600: "var(--orka-blue-600)", 700: "var(--orka-blue-700)", 750: "var(--orka-blue-750)",
          800: "var(--orka-blue-800)", 900: "var(--orka-blue-900)", d550: "var(--orka-blue-d550)",
        },
      },
      fontFamily: {
        sans: "var(--font-sans)",
        tech: "var(--font-tech)",
      },
      fontSize: {
        "2xs": "var(--fs-2xs)",
        xs: "var(--fs-xs)",
        sm: "var(--fs-sm)",
        base: "var(--fs-base)",
        md: "var(--fs-md)",
        lg: "var(--fs-lg)",
        xl: "var(--fs-xl)",
        "2xl": "var(--fs-2xl)",
        "3xl": "var(--fs-3xl)",
        "4xl": "var(--fs-4xl)",
      },
      borderRadius: {
        xs: "var(--radius-xs)",
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        pill: "var(--radius-pill)",
      },
      boxShadow: {
        xs: "var(--shadow-xs)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        xl: "var(--shadow-xl)",
      },
      transitionDuration: {
        fast: "var(--dur-fast)",
        normal: "var(--dur-normal)",
        slow: "var(--dur-slow)",
      },
      transitionTimingFunction: {
        standard: "var(--ease-standard)",
        out: "var(--ease-out)",
        spring: "var(--ease-spring)",
      },
      height: {
        "ctl-sm": "var(--ctl-sm)",
        "ctl-md": "var(--ctl-md)",
        "ctl-lg": "var(--ctl-lg)",
        input: "var(--input-h)",
        topbar: "var(--topbar-h)",
      },
      width: {
        side: "var(--side-w)",
        rail: "var(--side-rail)",
      },
    },
  },
  plugins: [],
};
