/**
 * WhatDoINeed — "How much do I need on the remaining assessments?"
 *
 * Maths (everything in course points out of 100, weights already applied):
 *   earned    = points from published marks
 *   available = points still possible from remaining items
 *   needed    = target − earned
 *     needed ≤ 0          → already secured, even with 0 on the rest
 *     needed > available  → impossible, even with full marks
 *     otherwise           → average (needed ÷ available) on what's left
 * Excused items don't count (their weight is shared by the others), exactly
 * like the official calculation.
 *
 * Props: data (GET /courses/{id}/gradebook/mine)
 */

import { useMemo, useState } from "react";
import {
  Alert,
  Box,
  Chip,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import BlockRoundedIcon from "@mui/icons-material/BlockRounded";
import FlagRoundedIcon from "@mui/icons-material/FlagRounded";

const fmt = (n) => (n == null ? "—" : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const ceil2 = (n) => Math.ceil(n * 100 - 1e-9) / 100;

/** Core calculation — pure, easy to test. */
export function planFor(items, target) {
  const counted = items.filter((i) => i.status !== "excused");
  const W = counted.reduce((s, i) => s + i.weight, 0);
  if (!W) return null;
  const graded = counted.filter((i) => i.status === "graded");
  const remaining = counted.filter((i) => i.status !== "graded");
  const earned = (graded.reduce((s, i) => s + (i.value / i.max_score) * i.weight, 0) / W) * 100;
  const available = (remaining.reduce((s, i) => s + i.weight, 0) / W) * 100;
  const needed = target - earned;

  let state;
  if (needed <= 0) state = "secured";
  else if (needed > available + 1e-9) state = "impossible";
  else state = "possible";

  const avgPct = state === "possible" ? ceil2((needed / available) * 100) : state === "secured" ? 0 : null;
  return {
    earned,
    available,
    needed: Math.max(needed, 0),
    state,
    avgPct,
    maxReachable: earned + available,
    remaining: remaining.map((i) => ({
      ...i,
      points: (i.weight / W) * 100,
      neededMark: avgPct == null ? null : ceil2((avgPct / 100) * i.max_score),
    })),
  };
}

function ProgressBar({ plan, target }) {
  const earned = Math.min(plan.earned, 100);
  const neededSeg = plan.state === "possible" ? plan.needed : 0;
  return (
    <Box sx={{ position: "relative", mt: 3 }}>
      <Stack direction="row" sx={{ height: 22, borderRadius: 2, overflow: "hidden", bgcolor: "action.hover" }}>
        <Tooltip title={`Earned: ${fmt(earned)} pts`}>
          <Box sx={{ width: `${earned}%`, bgcolor: "primary.main", transition: "width .3s" }} />
        </Tooltip>
        <Tooltip title={`Still needed: ${fmt(neededSeg)} pts`}>
          <Box sx={(t) => ({ width: `${neededSeg}%`, bgcolor: alpha(t.palette.warning.main, 0.7), transition: "width .3s" })} />
        </Tooltip>
      </Stack>
      <Box sx={{ position: "absolute", top: -6, bottom: -6, left: `${target}%`, width: 2, bgcolor: "text.primary", borderRadius: 1 }} />
      <Stack direction="row" spacing={2} sx={{ mt: 1.25, flexWrap: "wrap", gap: 1 }}>
        <Legend color="primary.main" label={`Earned ${fmt(plan.earned)}`} />
        {neededSeg > 0 && <Legend color="warning.main" label={`Needed ${fmt(neededSeg)}`} />}
        <Legend color="action.disabled" label={`Still available ${fmt(plan.available)}`} />
        <Legend color="text.primary" label={`Target ${fmt(target)}%`} line />
      </Stack>
    </Box>
  );
}

function Legend({ color, label, line }) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
      <Box sx={{ width: line ? 2 : 10, height: line ? 12 : 10, borderRadius: line ? 0 : "50%", bgcolor: color }} />
      <Typography variant="caption" sx={{ color: "text.secondary" }}>{label}</Typography>
    </Stack>
  );
}

export default function WhatDoINeed({ data }) {
  // Targets: "Pass" + every letter ABOVE the pass mark (a letter equal to the
  // pass mark would just duplicate "Pass").
  const targets = useMemo(() => {
    const letters = [...data.scale]
      .filter((e) => e.min_percent > data.pass_mark)
      .sort((a, b) => a.min_percent - b.min_percent)
      .map((e) => ({ key: e.letter, label: e.letter, pct: e.min_percent }));
    return [{ key: "__pass", label: "Pass", pct: data.pass_mark }, ...letters];
  }, [data]);
  const [targetKey, setTargetKey] = useState("__pass");
  const target = targets.find((t) => t.key === targetKey) ?? targets[0];

  const plan = useMemo(() => planFor(data.items, target.pct), [data, target]);
  const anyRemaining = data.items.some((i) => i.status === "hidden" || i.status === "not_graded");

  if (!plan)
    return <Alert severity="info">Every assessment is excused for you — there's nothing to calculate.</Alert>;
  if (!anyRemaining)
    return (
      <Alert severity="info">
        All your marks are in ({fmt(plan.earned)}%). Your official result appears when your teacher publishes final grades.
      </Alert>
    );

  const targetName = target.key === "__pass" ? "pass" : `get ${target.label}`;
  const box = {
    secured: { color: "success", icon: <CheckCircleRoundedIcon /> },
    impossible: { color: "error", icon: <BlockRoundedIcon /> },
    possible: { color: "warning", icon: <FlagRoundedIcon /> },
  }[plan.state];

  return (
    <Stack spacing={3}>
      {/* ---------- target picker ---------- */}
      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Typography variant="subtitle2" sx={{ mb: 1.25 }}>
          What's your goal?
        </Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={targetKey}
          onChange={(_, v) => v && setTargetKey(v)}
          sx={{ flexWrap: "wrap" }}
        >
          {targets.map((t) => (
            <ToggleButton key={t.key} value={t.key} sx={{ px: 2, fontWeight: 700 }}>
              {t.label}
              <Typography component="span" variant="caption" sx={{ ml: 0.75, color: "text.secondary" }}>
                {fmt(t.pct)}%
              </Typography>
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Paper>

      {/* ---------- answer ---------- */}
      <Paper
        variant="outlined"
        sx={(t) => ({ p: 3, borderColor: `${box.color}.main`, bgcolor: alpha(t.palette[box.color].main, 0.06) })}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start", color: `${box.color}.main` }}>
          <Box sx={{ mt: 0.25 }}>{box.icon}</Box>
          <Box sx={{ color: "text.primary" }}>
            <Typography variant="h6" sx={{ mb: 0.5 }}>
              {plan.state === "secured" && `You've already secured it — you'll ${targetName} even with 0 on the rest.`}
              {plan.state === "impossible" && `Unfortunately, you can't ${targetName} anymore.`}
              {plan.state === "possible" && `You need ${fmt(ceil2(plan.needed))} more points to ${targetName}.`}
            </Typography>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              You have <strong>{fmt(plan.earned)}</strong> points so far
              {plan.state === "possible" && (
                <>
                  , and <strong>{fmt(plan.available)}</strong> points are still available. That's an average of{" "}
                  <strong>{fmt(plan.avgPct)}%</strong> on the remaining assessments.
                </>
              )}
              {plan.state === "impossible" && (
                <>
                  . Even with full marks on everything left, the most you can reach is{" "}
                  <strong>{fmt(plan.maxReachable)}%</strong> (you need {fmt(target.pct)}%).
                </>
              )}
              {plan.state === "secured" && <>, and you only need {fmt(target.pct)}.</>}
            </Typography>
          </Box>
        </Stack>
        <ProgressBar plan={plan} target={target.pct} />
      </Paper>

      {/* ---------- per item ---------- */}
      {plan.state === "possible" && (
        <Paper variant="outlined" sx={{ overflow: "hidden" }}>
          <Box sx={{ px: 3, pt: 2.5, pb: 1 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
              What that means for each remaining assessment
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              If you score the same percentage on each. Doing better on one means you need less on the others — try the
              Grade Simulator.
            </Typography>
          </Box>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 600, pl: 3 }}>Assessment</TableCell>
                <TableCell align="center" sx={{ fontWeight: 600 }}>Worth</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600, pr: 3 }}>Aim for at least</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {plan.remaining.map((i) => (
                <TableRow key={i.id}>
                  <TableCell sx={{ pl: 3 }}>{i.name}</TableCell>
                  <TableCell align="center">{fmt(i.points)} pts</TableCell>
                  <TableCell align="right" sx={{ pr: 3, fontWeight: 700 }}>
                    {fmt(i.neededMark)} / {fmt(i.max_score)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      )}

      {/* ---------- every goal at a glance ---------- */}
      <Paper variant="outlined" sx={{ overflow: "hidden" }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 600, px: 3, pt: 2.5, pb: 1 }}>
          Every goal at a glance
        </Typography>
        <Table size="small">
          <TableBody>
            {targets.map((t) => {
              const p = planFor(data.items, t.pct);
              return (
                <TableRow key={t.key} hover selected={t.key === targetKey} onClick={() => setTargetKey(t.key)} sx={{ cursor: "pointer" }}>
                  <TableCell sx={{ pl: 3, width: 120 }}>
                    <Chip size="small" label={t.label} variant="outlined" sx={{ fontWeight: 700, minWidth: 48 }} />
                  </TableCell>
                  <TableCell sx={{ color: "text.secondary" }}>{fmt(t.pct)}%</TableCell>
                  <TableCell align="right" sx={{ pr: 3 }}>
                    {p.state === "secured" && <Typography variant="body2" sx={{ color: "success.main", fontWeight: 600 }}>Secured ✓</Typography>}
                    {p.state === "impossible" && <Typography variant="body2" sx={{ color: "text.disabled" }}>Out of reach</Typography>}
                    {p.state === "possible" && (
                      <Typography variant="body2">
                        average <strong>{fmt(p.avgPct)}%</strong> on what's left
                      </Typography>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Paper>

      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        Based only on the marks your teacher has shared. Assessments without a shared mark count as remaining. This is a
        planning tool, not an official result.
      </Typography>
    </Stack>
  );
}
