/**
 * AdminAttendancePolicyPage — URL: /admin/attendance-policy
 *
 * The admin sets, once per term:
 *   - term name + first day of week 1, number of weeks, midterm & final weeks
 *   - the absence limit (e.g. 30 %), how many lates make one absence,
 *     and when students get warned ("3 absences left", "1 absence left")
 * Every course uses these rules. A live example shows what they mean.
 */

import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import EventNoteRoundedIcon from "@mui/icons-material/EventNoteRounded";
import RuleRoundedIcon from "@mui/icons-material/RuleRounded";

import { getPolicy, updatePolicy } from "../api/term";
import { apiError } from "../api/gradebooks";
import { PageHeader, PageSkeleton, Section } from "../components/ui";

// Time zones by name → summer time works (a fixed "+3" would be wrong half of the year).
const ZONES = [
  ["Asia/Famagusta", "North Cyprus (Girne, Lefkoşa…)"],
  ["Asia/Nicosia", "Cyprus (Nicosia)"],
  ["Europe/Istanbul", "Türkiye (Istanbul)"],
  ["Asia/Riyadh", "Saudi Arabia"],
  ["Asia/Aden", "Yemen"],
  ["Asia/Dubai", "UAE"],
  ["Africa/Cairo", "Egypt"],
  ["Asia/Amman", "Jordan"],
  ["Europe/London", "United Kingdom"],
  ["UTC", "UTC"],
];

const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

export default function AdminAttendancePolicyPage() {
  const [p, setP] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [snack, setSnack] = useState(null);

  useEffect(() => {
    getPolicy()
      .then((d) => setP({ ...d, term_start: d.term_start || "", warn: d.warn_when_remaining.join(", ") }))
      .catch((err) => setError(apiError(err, "Could not load the settings.")));
  }, []);

  if (!p && !error) return <PageSkeleton variant="detail" />;
  if (!p) return <Alert severity="error">{error}</Alert>;

  const set = (patch) => setP((s) => ({ ...s, ...patch }));
  const weeks = Number(p.weeks_total) || 0;
  const teaching = Array.from({ length: weeks }, (_, i) => i + 1)
    .filter((w) => w !== num(p.midterm_week) && w !== num(p.final_week));
  const example = 2 * teaching.length;
  const allowed = Math.floor((example * (Number(p.max_absence_percent) || 0)) / 100);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const saved = await updatePolicy({
        term_name: p.term_name.trim(),
        term_start: p.term_start || null,
        weeks_total: Number(p.weeks_total),
        midterm_week: num(p.midterm_week),
        final_week: num(p.final_week),
        timezone: p.timezone,
        max_absence_percent: Number(p.max_absence_percent),
        lates_per_absence: Number(p.lates_per_absence),
        warn_when_remaining: p.warn.split(/[,\s]+/).filter(Boolean).map(Number),
      });
      setP({ ...saved, term_start: saved.term_start || "", warn: saved.warn_when_remaining.join(", ") });
      setSnack("Saved — every course now uses these rules.");
    } catch (err) {
      setError(apiError(err, "Could not save."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader eyebrow="Admin" title="Term & attendance" description="Term dates and absence rules for every course." />
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Stack spacing={3}>
        <Section title="Term" icon={<EventNoteRoundedIcon color="primary" />}>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", md: "repeat(3, 1fr)" } }}>
            <TextField label="Term name" value={p.term_name} onChange={(e) => set({ term_name: e.target.value })} placeholder="Spring 2027" />
            <TextField label="First day of week 1" type="date" value={p.term_start} onChange={(e) => set({ term_start: e.target.value })}
              slotProps={{ inputLabel: { shrink: true } }} helperText="Classes are created from this date" />
            <TextField label="Weeks in the term" type="number" value={p.weeks_total} onChange={(e) => set({ weeks_total: e.target.value })} />
            <TextField label="Midterm week" type="number" value={p.midterm_week ?? ""} onChange={(e) => set({ midterm_week: e.target.value })}
              helperText="No regular classes that week" />
            <TextField label="Final week" type="number" value={p.final_week ?? ""} onChange={(e) => set({ final_week: e.target.value })}
              helperText="No regular classes that week" />
            <TextField select label="Campus time zone" value={p.timezone} onChange={(e) => set({ timezone: e.target.value })}
              helperText="Summer time is handled automatically">
              {ZONES.map(([v, label]) => <MenuItem key={v} value={v}>{label}</MenuItem>)}
              {!ZONES.some(([v]) => v === p.timezone) && <MenuItem value={p.timezone}>{p.timezone}</MenuItem>}
            </TextField>
          </Box>
          <Stack direction="row" spacing={0.75} sx={{ flexWrap: "wrap", gap: 0.75, mt: 2 }}>
            {Array.from({ length: weeks }, (_, i) => i + 1).map((w) => (
              <Chip key={w} size="small"
                label={w === num(p.midterm_week) ? `W${w} Midterm` : w === num(p.final_week) ? `W${w} Final` : `W${w}`}
                color={teaching.includes(w) ? "primary" : "warning"} variant={teaching.includes(w) ? "outlined" : "filled"} />
            ))}
          </Stack>
          <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>
            {teaching.length} teaching weeks.
          </Typography>
        </Section>

        <Section title="Absence rules" icon={<RuleRoundedIcon color="primary" />}>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" } }}>
            <TextField label="Maximum absence (%)" type="number" value={p.max_absence_percent}
              onChange={(e) => set({ max_absence_percent: e.target.value })} helperText="Above this → NG (not allowed to pass)" />
            <TextField label="Lates that count as 1 absence" type="number" value={p.lates_per_absence}
              onChange={(e) => set({ lates_per_absence: e.target.value })} />
            <TextField label="Warn students when … absences are left" value={p.warn}
              onChange={(e) => set({ warn: e.target.value })} helperText="e.g. 3, 1" />
          </Box>
          <Paper variant="outlined" sx={{ p: 2, mt: 2, bgcolor: "background.default" }}>
            <Typography variant="body2">
              <strong>Example:</strong> a course with 2 classes a week has {example} classes this term. With{" "}
              {p.max_absence_percent}% a student may miss <strong>{allowed}</strong>; absence number {allowed + 1} gives{" "}
              <strong>NG</strong>. Every {p.lates_per_absence} lates count as one absence. Excused absences (accepted medical
              reports) don't count.
            </Typography>
          </Paper>
        </Section>

        <Box>
          <Button variant="contained" size="large" onClick={save} disabled={saving}>
            {saving ? <CircularProgress size={22} color="inherit" /> : "Save"}
          </Button>
        </Box>
      </Stack>

      <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity="success" onClose={() => setSnack(null)}>{snack}</Alert> : undefined}
      </Snackbar>
    </>
  );
}
