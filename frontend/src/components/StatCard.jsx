/**
 * StatCard — a single metric cell for the dashboard.
 *
 * Props:
 *  - icon: MUI icon node
 *  - label: string
 *  - value: number | string
 *  - color: theme palette key ("primary" | "warning" | ...), tints the icon
 *  - to: optional URL — makes the cell clickable
 *
 * Designed to sit inside <StatGroup>, which joins several cells into one
 * surface separated by hairlines.
 */

import { Box, ButtonBase, Paper, Stack, Typography } from "@mui/material";
import ArrowOutwardRoundedIcon from "@mui/icons-material/ArrowOutwardRounded";
import { useNavigate } from "react-router-dom";

import { FONT_DISPLAY } from "../theme";

export function StatGroup({ children }) {
  return (
    <Paper
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" },
        overflow: "hidden",
        "&& > * + *": {
          borderTop: { xs: 1, sm: 0 },
          borderLeft: { xs: 0, sm: 1 },
          borderColor: { xs: "divider", sm: "divider" },
        },
      }}
    >
      {children}
    </Paper>
  );
}

export default function StatCard({ icon, label, value, color = "primary", to }) {
  const navigate = useNavigate();

  const inner = (
    <Box sx={{ p: { xs: 2.5, md: 3 }, width: "100%", textAlign: "left" }}>
      <Stack sx={{ alignItems: "center", justifyContent: "space-between" }} direction="row">
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", color: `${color}.main`, "& svg": { fontSize: 18 } }}>
          {icon}
          <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 500 }}>
            {label}
          </Typography>
        </Stack>
        {to && (
          <ArrowOutwardRoundedIcon
            className="stat-arrow"
            sx={{
              fontSize: 16,
              color: "text.disabled",
              opacity: 0,
              transform: "translate(-4px, 4px)",
              transition: "opacity .2s, transform .2s",
            }}
          />
        )}
      </Stack>
      <Typography
        sx={{
          mt: 1.5,
          fontFamily: FONT_DISPLAY,
          fontWeight: 500,
          fontSize: { xs: "2.25rem", md: "2.75rem" },
          lineHeight: 1,
          letterSpacing: "-0.03em",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {value}
      </Typography>
    </Box>
  );

  if (!to) return <Box>{inner}</Box>;

  return (
    <ButtonBase
      onClick={() => navigate(to)}
      sx={{
        display: "block",
        fontFamily: "inherit",
        transition: "background-color .15s",
        "&:hover, &.Mui-focusVisible": { bgcolor: "action.hover" },
        "&:hover .stat-arrow, &.Mui-focusVisible .stat-arrow": { opacity: 1, transform: "none" },
      }}
    >
      {inner}
    </ButtonBase>
  );
}
