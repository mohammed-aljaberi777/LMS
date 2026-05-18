/**
 * MUI theme factory — supports both light and dark modes.
 *
 *   const theme = createAppTheme("light");
 *   const theme = createAppTheme("dark");
 *
 * Colors stay consistent across modes; only backgrounds and text invert.
 */

import { createTheme } from "@mui/material/styles";

export function createAppTheme(mode = "light") {
  const isDark = mode === "dark";

  return createTheme({
    palette: {
      mode,
      primary: {
        main: isDark ? "#60a5fa" : "#2563eb",
        light: "#93c5fd",
        dark: isDark ? "#3b82f6" : "#1e40af",
        contrastText: "#ffffff",
      },
      secondary: {
        main: isDark ? "#a78bfa" : "#7c3aed",
      },
      success: { main: isDark ? "#4ade80" : "#16a34a" },
      warning: { main: isDark ? "#fbbf24" : "#f59e0b" },
      error: { main: isDark ? "#f87171" : "#dc2626" },
      info: { main: isDark ? "#22d3ee" : "#0891b2" },
      background: {
        default: isDark ? "#0f172a" : "#f5f7fb",
        paper: isDark ? "#1e293b" : "#ffffff",
      },
      text: {
        primary: isDark ? "#f1f5f9" : "#0f172a",
        secondary: isDark ? "#94a3b8" : "#475569",
      },
      divider: isDark ? "#334155" : "#e2e8f0",
    },
    shape: {
      borderRadius: 10,
    },
    typography: {
      fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif',
      h1: { fontWeight: 700 },
      h2: { fontWeight: 700 },
      h3: { fontWeight: 700 },
      h4: { fontWeight: 600 },
      h5: { fontWeight: 600 },
      h6: { fontWeight: 600 },
      button: { textTransform: "none", fontWeight: 600 },
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { borderRadius: 10 } },
      },
      MuiPaper: {
        styleOverrides: { root: { borderRadius: 12 } },
      },
      MuiAppBar: {
        defaultProps: { color: "inherit", elevation: 0 },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            backgroundImage: "none", // remove MUI dark mode gradient
          },
        },
      },
    },
  });
}
