/**
 * AnalyticsTab — class performance at a glance for the teacher.
 *
 *  - KPIs: students, average, median, highest, lowest, pass / fail rate
 *  - Charts (recharts): letter distribution, pass vs fail, score histogram,
 *    average per assessment item
 *  - Item table + at-risk students (below the pass mark)
 *
 * During the term, students with missing marks are counted with their result
 * "so far" (flagged as partial). Incomplete (I) students are left out.
 *
 * Props: courseId, active, version
 */

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Chip,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip as MuiTooltip,
  Typography,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import InsightsRoundedIcon from "@mui/icons-material/InsightsRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { apiError, getAnalytics } from "../../api/gradebooks";
import { EmptyState, PageSkeleton, Section } from "../ui";

const fmt = (n) => (n == null ? "—" : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

function Kpi({ label, value, hint, color }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, flex: "1 1 140px", minWidth: 130 }}>
      <Typography variant="caption" sx={{ color: "text.secondary" }}>{label}</Typography>
      <Typography variant="h5" sx={{ fontWeight: 700, color: color ? `${color}.main` : "text.primary" }}>{value}</Typography>
      {hint && <Typography variant="caption" sx={{ color: "text.secondary" }}>{hint}</Typography>}
    </Paper>
  );
}

function ChartCard({ title, subtitle, children, height = 260 }) {
  return (
    <Paper variant="outlined" sx={{ p: 2.5, flex: "1 1 360px", minWidth: 0 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{title}</Typography>
      {subtitle && <Typography variant="caption" sx={{ color: "text.secondary" }}>{subtitle}</Typography>}
      <Box sx={{ height, mt: 1.5 }}>{children}</Box>
    </Paper>
  );
}

export default function AnalyticsTab({ courseId, active, version }) {
  const theme = useTheme();
  const [a, setA] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setA(await getAnalytics(courseId));
      setError(null);
    } catch (err) {
      setError(err.response?.status === 400 ? "not_configured" : apiError(err, "Could not load analytics."));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    if (active) load();
  }, [active, version, load]);

  if (loading) return <PageSkeleton variant="list" />;
  if (error === "not_configured") return <Alert severity="info">Set up the grading configuration and enter marks to see analytics.</Alert>;
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!a.counted_students)
    return (
      <Paper variant="outlined">
        <EmptyState icon={InsightsRoundedIcon} title="No marks yet" description="Charts appear as soon as you save some marks in Grade Entry." />
      </Paper>
    );

  const c = {
    primary: theme.palette.primary.main,
    error: theme.palette.error.main,
    success: theme.palette.success.main,
    warning: theme.palette.warning.main,
    grid: theme.palette.divider,
    text: theme.palette.text.secondary,
  };
  const axis = { tick: { fill: c.text, fontSize: 12 }, axisLine: { stroke: c.grid }, tickLine: false };
  const tooltip = {
    contentStyle: { background: theme.palette.background.paper, border: `1px solid ${c.grid}`, borderRadius: 8, fontSize: 13 },
    labelStyle: { color: theme.palette.text.primary, fontWeight: 600 },
    cursor: { fill: theme.palette.action.hover },
  };
  const passFail = [
    { name: "Pass", value: a.pass_count, color: c.success },
    { name: "Fail", value: a.fail_count, color: c.error },
  ].filter((d) => d.value > 0);
  const itemData = a.components.map((x) => ({ name: x.name, average: x.average_pct ?? 0, hasData: x.average_pct != null }));

  return (
    <Stack spacing={3}>
      {a.partial_count > 0 && (
        <Alert severity="info" variant="outlined">
          {a.partial_count} of {a.counted_students} students still have missing marks — their result <strong>so far</strong> is
          used. Numbers will settle as you enter the remaining marks.
        </Alert>
      )}

      {/* ---------- KPIs ---------- */}
      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.5 }}>
        <Kpi label="Students" value={a.students_total} hint={a.incomplete_count ? `${a.incomplete_count} incomplete (excluded)` : null} />
        <Kpi label="Class average" value={`${fmt(a.average)}%`} hint={`median ${fmt(a.median)}%`} />
        <Kpi label="Highest" value={`${fmt(a.highest)}%`} />
        <Kpi label="Lowest" value={`${fmt(a.lowest)}%`} />
        <Kpi label="Pass rate" value={`${fmt(a.pass_rate)}%`} hint={`${a.pass_count} students`} color="success" />
        <Kpi label="Fail rate" value={`${fmt(a.fail_rate)}%`} hint={`${a.fail_count} students`} color={a.fail_count ? "error" : null} />
      </Stack>

      {/* ---------- charts row 1 ---------- */}
      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 2 }}>
        <ChartCard title="Grade distribution" subtitle="Number of students per letter">
          <ResponsiveContainer>
            <BarChart data={a.letter_distribution} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={c.grid} />
              <XAxis dataKey="letter" {...axis} />
              <YAxis allowDecimals={false} {...axis} />
              <Tooltip {...tooltip} formatter={(v) => [v, "Students"]} />
              <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={44}>
                {a.letter_distribution.map((d) => (
                  <Cell key={d.letter} fill={d.failing ? c.error : c.primary} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Pass vs fail" subtitle={`Pass mark ${fmt(a.pass_mark)}%`}>
          <ResponsiveContainer>
            <PieChart>
              <Pie data={passFail} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="85%" paddingAngle={passFail.length > 1 ? 3 : 0} stroke="none">
                {passFail.map((d) => (
                  <Cell key={d.name} fill={d.color} />
                ))}
              </Pie>
              <Tooltip {...tooltip} formatter={(v, n) => [`${v} students`, n]} />
              <Legend verticalAlign="bottom" iconType="circle" formatter={(v) => <span style={{ color: c.text, fontSize: 13 }}>{v}</span>} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </Stack>

      {/* ---------- charts row 2 ---------- */}
      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 2 }}>
        <ChartCard title="Score distribution" subtitle="Students per 10-point range">
          <ResponsiveContainer>
            <BarChart data={a.histogram} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={c.grid} />
              <XAxis dataKey="range" {...axis} tick={{ fill: c.text, fontSize: 11 }} interval={0} />
              <YAxis allowDecimals={false} {...axis} />
              <Tooltip {...tooltip} formatter={(v) => [v, "Students"]} labelFormatter={(l) => `${l}%`} />
              <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={40}>
                {a.histogram.map((h, i) => (
                  <Cell key={h.range} fill={(i + 1) * 10 <= a.pass_mark ? c.error : c.primary} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Average per assessment" subtitle="Class average as % of each item's maximum">
          <ResponsiveContainer>
            <BarChart data={itemData} layout="vertical" margin={{ top: 8, right: 24, left: 8, bottom: 0 }}>
              <CartesianGrid horizontal={false} stroke={c.grid} />
              <XAxis type="number" domain={[0, 100]} unit="%" {...axis} />
              <YAxis type="category" dataKey="name" width={100} {...axis} />
              <Tooltip {...tooltip} formatter={(v, _n, p) => [p.payload.hasData ? `${fmt(v)}%` : "No marks yet", "Average"]} />
              <ReferenceLine x={a.pass_mark} stroke={c.error} strokeDasharray="4 4" />
              <Bar dataKey="average" radius={[0, 6, 6, 0]} maxBarSize={26}>
                {itemData.map((d) => (
                  <Cell key={d.name} fill={d.average < a.pass_mark ? c.warning : c.primary} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </Stack>

      {/* ---------- item table ---------- */}
      <Section title="Performance by assessment" icon={<InsightsRoundedIcon color="primary" />} flush>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 600, pl: 3 }}>Assessment</TableCell>
                <TableCell align="center" sx={{ fontWeight: 600 }}>Weight</TableCell>
                <TableCell align="center" sx={{ fontWeight: 600 }}>Average</TableCell>
                <TableCell align="center" sx={{ fontWeight: 600 }}>Highest</TableCell>
                <TableCell align="center" sx={{ fontWeight: 600 }}>Lowest</TableCell>
                <TableCell align="center" sx={{ fontWeight: 600 }}>Below pass</TableCell>
                <TableCell align="center" sx={{ fontWeight: 600, pr: 3 }}>Marked</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {a.components.map((x) => (
                <TableRow key={x.id} hover>
                  <TableCell sx={{ pl: 3 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{x.name}</Typography>
                    {x.category && <Typography variant="caption" sx={{ color: "text.secondary" }}>{x.category}</Typography>}
                  </TableCell>
                  <TableCell align="center">{fmt(x.weight)}%</TableCell>
                  <TableCell align="center" sx={{ fontWeight: 600, color: x.average_pct != null && x.average_pct < a.pass_mark ? "warning.main" : "text.primary" }}>
                    {x.average_pct == null ? "—" : `${fmt(x.average_pct)}%`}
                  </TableCell>
                  <TableCell align="center">{x.highest == null ? "—" : `${fmt(x.highest)} / ${fmt(x.max_score)}`}</TableCell>
                  <TableCell align="center">{x.lowest == null ? "—" : `${fmt(x.lowest)} / ${fmt(x.max_score)}`}</TableCell>
                  <TableCell align="center">{x.below_pass_count || "—"}</TableCell>
                  <TableCell align="center" sx={{ pr: 3 }}>
                    <MuiTooltip title={`${x.missing_count} missing · ${x.excused_count} excused`}>
                      <span>{x.graded_count} / {x.graded_count + x.missing_count + x.excused_count}</span>
                    </MuiTooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Section>

      {/* ---------- at risk ---------- */}
      <Section
        title={a.status === "published" ? "Students who did not pass" : "At-risk students"}
        icon={<WarningAmberRoundedIcon color={a.at_risk.length ? "warning" : "disabled"} />}
        flush
        action={<Chip size="small" label={a.at_risk.length} color={a.at_risk.length ? "warning" : "default"} />}
      >
        {a.at_risk.length === 0 ? (
          <Typography sx={{ px: 3, py: 2.5, color: "text.secondary" }}>Every student is currently at or above the pass mark.</Typography>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 600, pl: 3 }}>Student</TableCell>
                  <TableCell align="center" sx={{ fontWeight: 600 }}>Current</TableCell>
                  <TableCell align="center" sx={{ fontWeight: 600 }}>Best possible</TableCell>
                  <TableCell sx={{ fontWeight: 600, pr: 3 }}>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {a.at_risk.map((s) => (
                  <TableRow key={s.student_id} hover>
                    <TableCell sx={{ pl: 3 }}>
                      <Typography variant="body2" sx={{ fontWeight: 500 }}>{s.name}</Typography>
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>{s.email}</Typography>
                    </TableCell>
                    <TableCell align="center" sx={{ color: "error.main", fontWeight: 600 }}>
                      {fmt(s.percent)}%{s.is_partial && <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}> so far</Typography>}
                    </TableCell>
                    <TableCell align="center">{s.max_reachable == null ? "—" : `${fmt(s.max_reachable)}%`}</TableCell>
                    <TableCell sx={{ pr: 3 }}>
                      {!s.is_partial ? (
                        <Chip size="small" color="error" label="Failed" />
                      ) : s.cannot_pass ? (
                        <Chip size="small" color="error" variant="outlined" label="Can't reach pass mark" />
                      ) : (
                        <Chip size="small" color="warning" variant="outlined" label="Can still pass" />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Section>
    </Stack>
  );
}
