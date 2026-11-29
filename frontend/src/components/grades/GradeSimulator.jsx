/**
 * GradeSimulator — "what if I get X on the final?" for the student.
 *
 *  - Published marks are fixed (locked).  Excused items don't count.
 *  - Every item without a published mark is "remaining" → a slider.
 *  - The predicted % and letter update live, using the SAME maths as the
 *    server (computeFinal) and the course's scale.
 *  - Pure simulation: nothing is sent to the server, nothing is saved.
 *
 * Props: data (GET /courses/{id}/gradebook/mine)
 */

import { useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  InputAdornment,
  Paper,
  Slider,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import ScienceRoundedIcon from "@mui/icons-material/ScienceRounded";
import RestartAltRoundedIcon from "@mui/icons-material/RestartAltRounded";

import { letterFor } from "../../api/grading";
import { computeFinal } from "../../api/gradebooks";

const fmt = (n) => (n == null ? "—" : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const round = (n) => Math.round(n * 100) / 100;

/** 0–100% bar split into letters, with a marker at the predicted percentage. */
function ScaleBar({ scale, passMark, percent }) {
  const sorted = [...scale].sort((a, b) => a.min_percent - b.min_percent);
  return (
    <Box sx={{ position: "relative", mt: 3, mb: 1 }}>
      <Stack direction="row" sx={{ height: 28, borderRadius: 1.5, overflow: "hidden", border: 1, borderColor: "divider" }}>
        {sorted.map((e, i) => {
          const end = i < sorted.length - 1 ? sorted[i + 1].min_percent : 100;
          const failing = end <= passMark;
          const active = percent != null && percent >= e.min_percent && (percent < end || (i === sorted.length - 1 && percent <= 100));
          return (
            <Box
              key={e.letter}
              sx={(t) => ({
                flexBasis: `${end - e.min_percent}%`,
                display: "grid",
                placeItems: "center",
                fontSize: 11,
                fontWeight: 700,
                borderRight: 1,
                borderColor: "background.paper",
                color: active ? "#fff" : failing ? "error.main" : "primary.dark",
                bgcolor: active
                  ? failing ? "error.main" : "primary.main"
                  : alpha(failing ? t.palette.error.main : t.palette.primary.main, 0.1),
                transition: "background-color .2s",
                overflow: "hidden",
              })}
            >
              {end - e.min_percent >= 4 ? e.letter : ""}
            </Box>
          );
        })}
      </Stack>
      {percent != null && (
        <Box
          sx={{
            position: "absolute",
            top: -10,
            left: `${Math.min(Math.max(percent, 0), 100)}%`,
            transform: "translateX(-50%)",
            transition: "left .15s",
            width: 0,
            height: 0,
            borderLeft: "7px solid transparent",
            borderRight: "7px solid transparent",
            borderTop: "9px solid",
            borderTopColor: "text.primary",
          }}
        />
      )}
      <Stack direction="row" sx={{ justifyContent: "space-between", mt: 0.5 }}>
        <Typography variant="caption" sx={{ color: "text.secondary" }}>0%</Typography>
        <Typography variant="caption" sx={{ color: "error.main" }}>pass {fmt(passMark)}%</Typography>
        <Typography variant="caption" sx={{ color: "text.secondary" }}>100%</Typography>
      </Stack>
    </Box>
  );
}

export default function GradeSimulator({ data }) {
  const graded = data.items.filter((i) => i.status === "graded");
  const remaining = data.items.filter((i) => i.status === "hidden" || i.status === "not_graded");

  // Starting guess for remaining items: the student's current average (or 70%).
  const currentPct = useMemo(() => {
    const w = graded.reduce((s, i) => s + i.weight, 0);
    if (!w) return null;
    return (graded.reduce((s, i) => s + (i.value / i.max_score) * i.weight, 0) / w) * 100;
  }, [graded]);
  const startPct = currentPct ?? 70;

  const initial = useMemo(
    () => Object.fromEntries(remaining.map((i) => [i.id, round((startPct / 100) * i.max_score)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data],
  );
  const [guess, setGuess] = useState(initial);

  const setAll = (pct) => setGuess(Object.fromEntries(remaining.map((i) => [i.id, round((pct / 100) * i.max_score)])));

  const result = useMemo(() => {
    const cells = {};
    for (const i of data.items) {
      if (i.status === "graded") cells[i.id] = { value: i.value };
      else if (i.status === "excused") cells[i.id] = { excused: true };
      else cells[i.id] = { value: guess[i.id] ?? 0 };
    }
    const r = computeFinal(data.items, cells);
    return { ...r, letter: letterFor(r.final_percent, data.scale) };
  }, [data, guess]);

  if (remaining.length === 0)
    return (
      <Alert severity="info" icon={<ScienceRoundedIcon />}>
        All your marks are in — there's nothing left to simulate. Your final result appears when your teacher publishes
        final grades.
      </Alert>
    );

  const passed = result.final_percent != null && result.final_percent >= data.pass_mark;
  const color = passed ? "primary" : "error";

  return (
    <Stack spacing={3}>
      <Alert severity="info" variant="outlined" icon={<ScienceRoundedIcon />}>
        <strong>Simulation only.</strong> Try marks for the assessments you haven't received yet. Nothing is saved and
        your official grades don't change.
      </Alert>

      {/* ---------- predicted result ---------- */}
      <Paper variant="outlined" sx={(t) => ({ p: 3, borderColor: `${color}.main`, bgcolor: alpha(t.palette[color].main, 0.04), position: { md: "sticky" }, top: { md: 72 }, zIndex: 2 })}>
        <Stack direction="row" spacing={2.5} sx={{ alignItems: "center" }}>
          <Box sx={{ width: 76, height: 76, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: `${color}.main`, color: `${color}.contrastText`, fontSize: 30, fontWeight: 800, flexShrink: 0, transition: "background-color .2s" }}>
            {result.letter ?? "—"}
          </Box>
          <Box>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>Predicted final result</Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: "baseline" }}>
              <Typography variant="h3" sx={{ fontWeight: 800 }}>{fmt(result.final_percent)}%</Typography>
              <Chip size="small" label={passed ? "Pass" : "Fail"} color={color} />
            </Stack>
          </Box>
        </Stack>
        <ScaleBar scale={data.scale} passMark={data.pass_mark} percent={result.final_percent} />
      </Paper>

      {/* ---------- remaining items (sliders) ---------- */}
      <Paper variant="outlined" sx={{ p: 3 }}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ justifyContent: "space-between", alignItems: { sm: "center" }, mb: 2 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
            Your guesses ({remaining.length} remaining)
          </Typography>
          <Stack direction="row" spacing={0.5} sx={{ flexWrap: "wrap", gap: 0.5 }}>
            {[50, 70, 90, 100].map((p) => (
              <Button key={p} size="small" variant="outlined" onClick={() => setAll(p)}>
                All {p}%
              </Button>
            ))}
            <Tooltip title={currentPct != null ? `Back to your current average (${fmt(currentPct)}%)` : "Reset"}>
              <Button size="small" startIcon={<RestartAltRoundedIcon />} onClick={() => setGuess(initial)}>
                Reset
              </Button>
            </Tooltip>
          </Stack>
        </Stack>

        <Stack spacing={3}>
          {remaining.map((i) => {
            const v = guess[i.id] ?? 0;
            return (
              <Box key={i.id}>
                <Stack direction="row" spacing={2} sx={{ alignItems: "center", justifyContent: "space-between" }}>
                  <Box>
                    <Typography sx={{ fontWeight: 600 }}>{i.name}</Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>
                      Worth {fmt(i.weight)}% · adds {fmt((v / i.max_score) * i.weight)} of {fmt(i.weight)} pts
                    </Typography>
                  </Box>
                  <TextField
                    size="small"
                    type="number"
                    value={v}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (!isNaN(n)) setGuess((g) => ({ ...g, [i.id]: Math.min(Math.max(n, 0), i.max_score) }));
                    }}
                    sx={{ width: 120 }}
                    slotProps={{
                      htmlInput: { min: 0, max: i.max_score, step: 0.5 },
                      input: { endAdornment: <InputAdornment position="end">/{fmt(i.max_score)}</InputAdornment> },
                    }}
                  />
                </Stack>
                <Slider
                  value={v}
                  min={0}
                  max={i.max_score}
                  step={i.max_score > 20 ? 1 : 0.5}
                  onChange={(_, val) => setGuess((g) => ({ ...g, [i.id]: val }))}
                  valueLabelDisplay="auto"
                  aria-label={`${i.name} guess`}
                  sx={{ mt: 0.5 }}
                />
              </Box>
            );
          })}
        </Stack>
      </Paper>

      {/* ---------- fixed marks ---------- */}
      {(graded.length > 0 || data.items.some((i) => i.status === "excused")) && (
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1.5 }}>
            Marks you already have
          </Typography>
          <Stack spacing={1}>
            {data.items
              .filter((i) => i.status === "graded" || i.status === "excused")
              .map((i) => (
                <Stack key={i.id} direction="row" spacing={1} sx={{ alignItems: "center" }}>
                  <LockRoundedIcon sx={{ fontSize: 15, color: "text.disabled" }} />
                  <Typography variant="body2" sx={{ flexGrow: 1 }}>
                    {i.name} <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>· {fmt(i.weight)}%</Typography>
                  </Typography>
                  {i.status === "excused" ? (
                    <Chip size="small" label="Excused — not counted" />
                  ) : (
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {fmt(i.value)} / {fmt(i.max_score)}
                    </Typography>
                  )}
                </Stack>
              ))}
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}
