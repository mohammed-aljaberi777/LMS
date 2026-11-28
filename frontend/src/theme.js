/**
 * Design system — MUI theme factory for light and dark modes.
 *
 *   const theme = createAppTheme("light");
 *   const theme = createAppTheme("dark");
 *
 * Visual identity:
 *  - Warm paper canvas with ink text; a single deep-green brand colour.
 *  - Fraunces (serif) for display headings, Inter for interface text.
 *  - Surfaces are defined by hairline borders, not heavy shadows.
 *  - Status colours are used as soft tints, never as loud solid blocks.
 *
 * Almost all styling lives here as component overrides so every page and
 * dialog inherits the same look without per-page CSS.
 */

import { alpha, createTheme } from "@mui/material/styles";

export const FONT_DISPLAY =
  '"Fraunces Variable", "Fraunces", Georgia, "Times New Roman", serif';
export const FONT_BODY =
  '"Inter Variable", "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const EASE = "cubic-bezier(0.2, 0, 0, 1)";

function buildPalette(mode) {
  const dark = mode === "dark";
  return {
    mode,
    primary: dark
      ? {
          main: "#6FC7A6",
          light: "#9ADBC2",
          dark: "#4FA888",
          contrastText: "#0B1512",
          50: "rgba(111, 199, 166, 0.08)",
          100: "rgba(111, 199, 166, 0.14)",
        }
      : {
          main: "#1D5C4A",
          light: "#3B8069",
          dark: "#134436",
          contrastText: "#FFFFFF",
          50: "#EEF5F1",
          100: "#DFECE5",
        },
    secondary: dark
      ? { main: "#E2B36B", contrastText: "#1B1408" }
      : { main: "#9A6312", contrastText: "#FFFFFF" },
    success: { main: dark ? "#6CCB8E" : "#2B7A4B" },
    warning: { main: dark ? "#E9B15C" : "#B26A00" },
    error: { main: dark ? "#F0857A" : "#B93A2E" },
    info: { main: dark ? "#7FB6E6" : "#2C6693" },
    background: {
      default: dark ? "#111413" : "#F6F4EF",
      paper: dark ? "#181C1A" : "#FFFFFF",
    },
    text: {
      primary: dark ? "#ECEEEA" : "#181B1A",
      secondary: dark ? "#A3ABA6" : "#5C6460",
      disabled: dark ? "#626A66" : "#A4AAA6",
    },
    divider: dark ? "rgba(236, 238, 234, 0.10)" : "rgba(24, 27, 26, 0.09)",
    action: {
      hover: dark ? "rgba(236, 238, 234, 0.05)" : "rgba(24, 27, 26, 0.04)",
      selected: dark ? "rgba(236, 238, 234, 0.08)" : "rgba(24, 27, 26, 0.06)",
      disabledBackground: dark
        ? "rgba(236, 238, 234, 0.08)"
        : "rgba(24, 27, 26, 0.07)",
    },
    // Custom tokens (not part of the MUI palette contract).
    surface: {
      sunken: dark ? "#0D100F" : "#EFECE5",
      raised: dark ? "#1E2321" : "#FFFFFF",
      ink: dark ? "#0C1512" : "#12352B",
    },
  };
}

function buildShadows(mode) {
  const c = mode === "dark" ? "0, 0, 0" : "30, 34, 28";
  const k = mode === "dark" ? 2.2 : 1;
  const s = (y, blur, a, y2 = 1, blur2 = 2, a2 = 0.04) =>
    `0 ${y}px ${blur}px rgba(${c}, ${a * k}), 0 ${y2}px ${blur2}px rgba(${c}, ${a2 * k})`;
  const shadows = ["none"];
  for (let i = 1; i <= 24; i += 1) {
    if (i === 1) shadows.push(s(1, 2, 0.04, 0, 0, 0));
    else if (i <= 4) shadows.push(s(4, 12, 0.06));
    else if (i <= 8) shadows.push(s(12, 32, 0.1, 2, 6, 0.05));
    else shadows.push(s(24, 64, 0.16, 4, 12, 0.06));
  }
  return shadows;
}

const SOFT_COLORS = ["primary", "secondary", "success", "warning", "error", "info"];

export function createAppTheme(mode = "light") {
  const palette = buildPalette(mode);
  const dark = mode === "dark";
  const hairline = `1px solid ${palette.divider}`;

  return createTheme({
    palette,
    shadows: buildShadows(mode),
    // sx borderRadius multiplies this: borderRadius: 2 → 12px.
    shape: { borderRadius: 6 },
    typography: {
      fontFamily: FONT_BODY,
      fontSize: 14,
      h1: { fontFamily: FONT_DISPLAY, fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1.05 },
      h2: { fontFamily: FONT_DISPLAY, fontWeight: 500, letterSpacing: "-0.025em", lineHeight: 1.1 },
      h3: {
        fontFamily: FONT_DISPLAY,
        fontWeight: 500,
        fontSize: "2.25rem",
        letterSpacing: "-0.02em",
        lineHeight: 1.15,
      },
      h4: {
        fontFamily: FONT_DISPLAY,
        fontWeight: 500,
        fontSize: "1.875rem",
        letterSpacing: "-0.02em",
        lineHeight: 1.2,
        "@media (max-width:600px)": { fontSize: "1.6rem" },
      },
      h5: { fontWeight: 600, fontSize: "1.125rem", letterSpacing: "-0.01em", lineHeight: 1.35 },
      h6: { fontWeight: 600, fontSize: "1rem", letterSpacing: "-0.005em", lineHeight: 1.4 },
      subtitle1: { fontWeight: 500, fontSize: "0.9375rem", lineHeight: 1.5 },
      subtitle2: { fontWeight: 600, fontSize: "0.8125rem", lineHeight: 1.5 },
      body1: { fontSize: "0.9375rem", lineHeight: 1.6 },
      body2: { fontSize: "0.8438rem", lineHeight: 1.55 },
      caption: { fontSize: "0.75rem", lineHeight: 1.5 },
      overline: {
        fontSize: "0.6875rem",
        fontWeight: 600,
        letterSpacing: "0.08em",
        lineHeight: 1.6,
      },
      button: { textTransform: "none", fontWeight: 600, letterSpacing: 0 },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          "html, body, #root": { height: "100%" },
          body: {
            WebkitFontSmoothing: "antialiased",
            MozOsxFontSmoothing: "grayscale",
            fontFeatureSettings: '"cv11", "ss03"',
            textRendering: "optimizeLegibility",
          },
          "::selection": {
            background: alpha(palette.primary.main, dark ? 0.4 : 0.18),
          },
          "*": { scrollbarWidth: "thin", scrollbarColor: `${alpha(palette.text.primary, 0.2)} transparent` },
          "@keyframes lms-rise": {
            from: { opacity: 0, transform: "translateY(8px)" },
            to: { opacity: 1, transform: "none" },
          },
          "@keyframes lms-fade": { from: { opacity: 0 }, to: { opacity: 1 } },
          "@media (prefers-reduced-motion: reduce)": {
            "*, *::before, *::after": {
              animationDuration: "0.001ms !important",
              transitionDuration: "0.001ms !important",
            },
          },
        },
      },

      /* ---------- Surfaces ---------- */
      MuiPaper: {
        styleOverrides: {
          root: { backgroundImage: "none", borderRadius: 14 },
          elevation1: { border: hairline, boxShadow: "0 1px 2px rgba(30, 34, 28, 0.03)" },
          outlined: { borderColor: palette.divider },
        },
      },
      MuiCard: {
        styleOverrides: { root: { backgroundImage: "none", borderRadius: 14 } },
      },
      MuiAppBar: {
        defaultProps: { color: "inherit", elevation: 0 },
        styleOverrides: { root: { border: "none", borderRadius: 0, boxShadow: "none" } },
      },
      MuiDrawer: {
        styleOverrides: { paper: { borderRadius: 0, backgroundImage: "none" } },
      },
      MuiDivider: { styleOverrides: { root: { borderColor: palette.divider } } },

      /* ---------- Buttons ---------- */
      MuiButtonBase: { defaultProps: { disableRipple: true } },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: 9,
            paddingInline: 16,
            minHeight: 38,
            fontSize: "0.875rem",
            lineHeight: 1.3,
            transition: `background-color .15s ${EASE}, border-color .15s ${EASE}, color .15s ${EASE}, transform .1s ${EASE}, box-shadow .15s ${EASE}`,
            "&:active": { transform: "scale(0.98)" },
            "&.Mui-focusVisible": {
              boxShadow: `0 0 0 3px ${alpha(palette.primary.main, 0.3)}`,
            },
          },
          sizeSmall: { minHeight: 32, paddingInline: 12, fontSize: "0.8125rem", borderRadius: 8 },
          sizeLarge: { minHeight: 46, paddingInline: 22, fontSize: "0.9375rem", borderRadius: 10 },
          contained: {
            boxShadow: `inset 0 1px 0 ${alpha("#fff", 0.12)}, 0 1px 2px rgba(20, 24, 20, 0.16)`,
            "&:hover": {
              boxShadow: `inset 0 1px 0 ${alpha("#fff", 0.12)}, 0 2px 6px rgba(20, 24, 20, 0.2)`,
            },
          },
          outlined: {
            borderColor: alpha(palette.text.primary, 0.16),
            backgroundColor: palette.background.paper,
            "&:hover": { borderColor: alpha(palette.text.primary, 0.3) },
          },
          outlinedPrimary: {
            color: palette.text.primary,
            "&:hover": {
              backgroundColor: palette.action.hover,
              borderColor: alpha(palette.text.primary, 0.3),
            },
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            borderRadius: 9,
            transition: `background-color .15s ${EASE}, color .15s ${EASE}`,
            "&.Mui-focusVisible": {
              boxShadow: `0 0 0 3px ${alpha(palette.primary.main, 0.3)}`,
            },
          },
        },
      },
      MuiFab: { styleOverrides: { root: { boxShadow: "0 6px 18px rgba(20,24,20,.18)" } } },

      /* ---------- Inputs ---------- */
      MuiTextField: { defaultProps: { variant: "outlined" } },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 10,
            backgroundColor: dark ? alpha("#fff", 0.02) : "#fff",
            transition: `box-shadow .15s ${EASE}`,
            "& .MuiOutlinedInput-notchedOutline": {
              borderColor: alpha(palette.text.primary, 0.16),
              transition: `border-color .15s ${EASE}`,
            },
            "&:hover .MuiOutlinedInput-notchedOutline": {
              borderColor: alpha(palette.text.primary, 0.32),
            },
            "&.Mui-focused": { boxShadow: `0 0 0 3px ${alpha(palette.primary.main, 0.16)}` },
            "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
              borderWidth: 1,
              borderColor: palette.primary.main,
            },
            "&.Mui-error.Mui-focused": { boxShadow: `0 0 0 3px ${alpha(palette.error.main, 0.16)}` },
          },
          input: { "&::placeholder": { color: palette.text.disabled, opacity: 1 } },
        },
      },
      MuiInputLabel: { styleOverrides: { root: { fontSize: "0.9rem" } } },
      MuiFormHelperText: { styleOverrides: { root: { marginInline: 2, marginTop: 6 } } },
      MuiSelect: { styleOverrides: { icon: { color: palette.text.secondary } } },
      MuiCheckbox: { styleOverrides: { root: { borderRadius: 8 } } },

      /* ---------- Chips: status colours become soft tints ---------- */
      MuiChip: {
        styleOverrides: {
          root: {
            borderRadius: 7,
            fontWeight: 500,
            fontSize: "0.75rem",
            height: 26,
            transition: `background-color .15s ${EASE}, border-color .15s ${EASE}`,
            variants: [
              ...SOFT_COLORS.map((color) => ({
                props: { variant: "filled", color },
                style: {
                  backgroundColor: alpha(palette[color].main, dark ? 0.18 : 0.1),
                  color: dark ? palette[color].main : palette[color].dark || palette[color].main,
                  "&.MuiChip-clickable:hover": {
                    backgroundColor: alpha(palette[color].main, dark ? 0.26 : 0.16),
                  },
                  "& .MuiChip-icon, & .MuiChip-deleteIcon": { color: "inherit" },
                },
              })),
              ...SOFT_COLORS.map((color) => ({
                props: { variant: "outlined", color },
                style: {
                  borderColor: alpha(palette[color].main, 0.35),
                  backgroundColor: alpha(palette[color].main, dark ? 0.08 : 0.04),
                },
              })),
              {
                props: { variant: "filled", color: "default" },
                style: {
                  backgroundColor: alpha(palette.text.primary, dark ? 0.1 : 0.06),
                  color: palette.text.secondary,
                },
              },
            ],
          },
          sizeSmall: { height: 22, fontSize: "0.7188rem" },
          outlined: { borderColor: alpha(palette.text.primary, 0.14) },
          icon: { fontSize: 15, marginLeft: 6 },
        },
      },

      /* ---------- Lists & menus ---------- */
      MuiListItemButton: {
        styleOverrides: {
          root: {
            transition: `background-color .12s ${EASE}`,
            "&.Mui-focusVisible": { backgroundColor: palette.action.selected },
          },
        },
      },
      MuiListItemIcon: { styleOverrides: { root: { minWidth: 40, color: palette.text.secondary } } },
      MuiListItemText: {
        styleOverrides: {
          primary: { fontWeight: 500, fontSize: "0.9063rem" },
          secondary: { fontSize: "0.8125rem" },
        },
      },
      MuiMenu: {
        styleOverrides: {
          paper: {
            border: hairline,
            borderRadius: 12,
            marginTop: 6,
            minWidth: 180,
          },
          list: { padding: 6 },
        },
      },
      MuiMenuItem: {
        styleOverrides: {
          root: {
            borderRadius: 7,
            fontSize: "0.875rem",
            minHeight: 36,
            paddingInline: 10,
          },
        },
      },
      MuiPopover: { styleOverrides: { paper: { border: hairline } } },
      MuiAutocomplete: { styleOverrides: { paper: { border: hairline, marginTop: 6 } } },

      /* ---------- Dialogs ---------- */
      MuiDialog: {
        styleOverrides: {
          paper: { borderRadius: 18, border: hairline, backgroundImage: "none" },
          paperFullScreen: { borderRadius: 0, border: "none" },
        },
      },
      MuiDialogTitle: {
        styleOverrides: {
          root: {
            fontFamily: FONT_DISPLAY,
            fontWeight: 500,
            fontSize: "1.375rem",
            letterSpacing: "-0.015em",
            padding: "24px 28px 8px",
          },
        },
      },
      MuiDialogContent: {
        styleOverrides: {
          root: {
            padding: "12px 28px 20px",
            ".MuiDialogTitle-root + &": { paddingTop: 12 },
          },
        },
      },
      MuiDialogActions: {
        styleOverrides: {
          root: {
            padding: "14px 28px 20px",
            gap: 4,
            borderTop: hairline,
            backgroundColor: dark ? alpha("#fff", 0.015) : alpha(palette.text.primary, 0.015),
          },
        },
      },
      MuiBackdrop: {
        styleOverrides: {
          root: {
            "&:not(.MuiBackdrop-invisible)": {
              backgroundColor: dark ? "rgba(0,0,0,.6)" : "rgba(24, 27, 26, 0.32)",
              backdropFilter: "blur(3px)",
            },
          },
        },
      },

      /* ---------- Tables ---------- */
      MuiTableContainer: { styleOverrides: { root: { borderRadius: "inherit" } } },
      MuiTableCell: {
        styleOverrides: {
          root: { borderBottomColor: palette.divider, padding: "14px 20px", fontSize: "0.875rem" },
          head: {
            fontSize: "0.6875rem",
            fontWeight: 600,
            letterSpacing: "0.07em",
            textTransform: "uppercase",
            color: palette.text.secondary,
            backgroundColor: dark ? alpha("#fff", 0.025) : "#FAF9F6",
            paddingBlock: 11,
            whiteSpace: "nowrap",
          },
        },
      },
      MuiTableRow: {
        styleOverrides: {
          root: {
            transition: `background-color .12s ${EASE}`,
            "&:last-child td": { borderBottom: 0 },
            "&.MuiTableRow-hover:hover": { backgroundColor: palette.action.hover },
          },
        },
      },

      /* ---------- Tabs ---------- */
      MuiTabs: {
        styleOverrides: {
          root: { minHeight: 42 },
          indicator: { height: 2, borderRadius: 2 },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            minHeight: 42,
            minWidth: 0,
            paddingInline: 4,
            marginRight: 24,
            fontWeight: 500,
            fontSize: "0.9rem",
            color: palette.text.secondary,
            "&.Mui-selected": { color: palette.text.primary, fontWeight: 600 },
          },
        },
      },
      MuiToggleButton: {
        styleOverrides: { root: { borderRadius: 9, textTransform: "none", fontWeight: 500 } },
      },

      /* ---------- Feedback ---------- */
      MuiAlert: {
        styleOverrides: {
          root: {
            borderRadius: 11,
            fontSize: "0.875rem",
            alignItems: "center",
            border: "1px solid transparent",
            variants: ["success", "info", "warning", "error"].map((severity) => ({
              props: { severity, variant: "standard" },
              style: {
                backgroundColor: alpha(palette[severity].main, dark ? 0.14 : 0.07),
                borderColor: alpha(palette[severity].main, 0.22),
                color: palette.text.primary,
                "& .MuiAlert-icon": { color: palette[severity].main },
              },
            })),
          },
          icon: { fontSize: 20, marginRight: 10 },
        },
      },
      MuiSnackbar: {
        styleOverrides: {
          root: {
            "& .MuiAlert-root": {
              backgroundColor: dark ? "#262C29" : "#1B211E",
              color: "#F2F4F0",
              border: "none",
              boxShadow: "0 12px 32px rgba(16, 20, 18, 0.28)",
              paddingInline: 16,
              "& .MuiAlert-action .MuiIconButton-root": { color: alpha("#fff", 0.7) },
            },
          },
        },
      },
      MuiTooltip: {
        defaultProps: { arrow: false, enterDelay: 300 },
        styleOverrides: {
          tooltip: {
            backgroundColor: dark ? "#2A302D" : "#1B211E",
            color: "#F2F4F0",
            fontSize: "0.75rem",
            fontWeight: 500,
            borderRadius: 7,
            padding: "6px 10px",
          },
        },
      },
      MuiLinearProgress: {
        styleOverrides: {
          root: {
            height: 6,
            borderRadius: 6,
            backgroundColor: alpha(palette.text.primary, 0.08),
          },
          bar: { borderRadius: 6 },
        },
      },
      MuiSkeleton: {
        defaultProps: { animation: "wave" },
        styleOverrides: {
          root: { backgroundColor: alpha(palette.text.primary, dark ? 0.08 : 0.06), borderRadius: 8 },
          text: { borderRadius: 5 },
        },
      },
      MuiBadge: {
        styleOverrides: {
          badge: { fontWeight: 600, fontSize: "0.6563rem", minWidth: 17, height: 17, padding: "0 4px" },
        },
      },
      MuiAvatar: {
        styleOverrides: {
          root: { fontWeight: 600, fontSize: "0.875rem", letterSpacing: "0.01em" },
        },
      },
      MuiLink: {
        defaultProps: { underline: "hover" },
        styleOverrides: { root: { fontWeight: 500 } },
      },
      MuiAccordion: {
        defaultProps: { disableGutters: true, elevation: 0 },
        styleOverrides: {
          root: { border: hairline, "&::before": { display: "none" } },
        },
      },
    },
  });
}
