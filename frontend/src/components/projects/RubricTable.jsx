/**
 * RubricTable — shows a milestone's rubric (criteria × levels).
 *
 * Props:
 *   rubric     [{ id, title, description, max_points, levels: [{label, points, description}] }]
 *   scores     { criterionId: points }   highlights the chosen level (optional)
 *   onSelect   (criterionId, points) => void   makes level cells clickable (grading)
 */

import { Box, Paper, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";

const fmt = (n) => (n == null ? "—" : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

export default function RubricTable({ rubric, scores, onSelect }) {
  if (!rubric?.length) return null;
  const total = rubric.reduce((s, c) => s + c.max_points, 0);
  const earned = scores ? rubric.reduce((s, c) => s + (scores[c.id] ?? 0), 0) : null;
  return (
    <Stack spacing={1.25}>
      {rubric.map((c) => {
        const chosen = scores?.[c.id];
        return (
          <Paper key={c.id} variant="outlined" sx={{ p: 1.5 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "baseline", mb: 1 }}>
              <Typography variant="body2" sx={{ fontWeight: 700, flexGrow: 1 }}>{c.title}</Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {chosen != null ? <strong>{fmt(chosen)} / {fmt(c.max_points)}</strong> : `${fmt(c.max_points)} pts`}
              </Typography>
            </Stack>
            {c.description && <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 1 }}>{c.description}</Typography>}
            <Box sx={{ display: "grid", gap: 0.75, gridTemplateColumns: `repeat(${c.levels.length}, minmax(0, 1fr))` }}>
              {c.levels.map((lv) => {
                const active = chosen != null && Math.abs(chosen - lv.points) < 1e-9;
                return (
                  <Box
                    key={lv.label}
                    role={onSelect ? "button" : undefined}
                    tabIndex={onSelect ? 0 : undefined}
                    onClick={onSelect ? () => onSelect(c.id, lv.points) : undefined}
                    onKeyDown={onSelect ? (e) => (e.key === "Enter" || e.key === " ") && onSelect(c.id, lv.points) : undefined}
                    sx={(t) => ({
                      p: 1, borderRadius: 1.5, border: 1, textAlign: "center",
                      borderColor: active ? "primary.main" : "divider",
                      bgcolor: active ? alpha(t.palette.primary.main, 0.12) : "transparent",
                      cursor: onSelect ? "pointer" : "default",
                      transition: "background-color .15s, border-color .15s",
                      "&:hover": onSelect ? { borderColor: "primary.main" } : {},
                    })}
                  >
                    <Typography variant="caption" sx={{ fontWeight: 700, display: "block" }}>{lv.label}</Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>{fmt(lv.points)}</Typography>
                    {lv.description && <Typography variant="caption" sx={{ display: "block", color: "text.secondary", fontSize: 11, mt: 0.25 }}>{lv.description}</Typography>}
                  </Box>
                );
              })}
            </Box>
          </Paper>
        );
      })}
      <Typography variant="caption" sx={{ color: "text.secondary", textAlign: "right" }}>
        {earned != null ? <strong>Total {fmt(earned)} / {fmt(total)}</strong> : `Total ${fmt(total)} points`}
      </Typography>
    </Stack>
  );
}
