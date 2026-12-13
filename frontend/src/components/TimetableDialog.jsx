/**
 * TimetableDialog — the teacher's weekly timetable for a course.
 *
 * e.g.  Sunday   10:00 · 90 min · In person (A101)
 *       Tuesday  10:00 · 90 min · Online
 * Saving creates every class of the term (midterm and final weeks skipped).
 * Saving again replaces only the FUTURE classes that came from the timetable.
 *
 * Props: open, courseId, onClose, onSaved(result)
 */

import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import MeetingRoomRoundedIcon from "@mui/icons-material/MeetingRoomRounded";
import VideocamRoundedIcon from "@mui/icons-material/VideocamRounded";

import { DAY_NAMES, getPolicy, getSchedule, saveSchedule } from "../api/term";
import { apiError } from "../api/gradebooks";

const blank = () => ({ day: 6, start: "10:00", duration_minutes: 90, mode: "in_person", location: "" });

export default function TimetableDialog({ open, courseId, onClose, onSaved }) {
  const [slots, setSlots] = useState([]);
  const [reminders, setReminders] = useState([10]);
  const [policy, setPolicy] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    Promise.all([getSchedule(courseId), getPolicy()])
      .then(([s, p]) => {
        setSlots(s.slots.map((x) => ({ ...x, location: x.location || "" })));
        setReminders(s.reminders || [10]);
        setPolicy(p);
      })
      .catch((err) => setError(apiError(err, "Could not load the timetable.")));
  }, [open, courseId]);

  const setSlot = (i, patch) => setSlots((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const teaching = policy?.teaching_weeks?.length || 0;
  const total = slots.length * teaching;
  const allowed = policy ? Math.floor((total * policy.max_absence_percent) / 100) : 0;

  async function save() {
    if (!window.confirm(
      "Save the timetable? Upcoming classes from the old timetable are replaced by the new ones (past classes are kept).",
    )) return;
    setSaving(true);
    setError(null);
    try {
      const res = await saveSchedule(courseId, slots.map((s) => ({
        ...s, duration_minutes: Number(s.duration_minutes), location: s.mode === "in_person" ? s.location : null,
      })), reminders);
      onSaved?.(res);
      onClose();
    } catch (err) {
      setError(apiError(err, "Could not save the timetable."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={() => !saving && onClose()} maxWidth="md" fullWidth>
      <DialogTitle>Weekly timetable</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          {policy && !policy.term_start && (
            <Alert severity="warning">The admin hasn't set the term start date yet — the timetable is saved, and classes are created later.</Alert>
          )}
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            Add your weekly classes. Every class of <strong>{policy?.term_name || "the term"}</strong> is created automatically
            — {teaching} teaching weeks (midterm and final weeks skipped).
          </Typography>

          {slots.map((s, i) => (
            <Paper key={i} variant="outlined" sx={{ p: 2 }}>
              <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ alignItems: { md: "center" } }}>
                <TextField select size="small" label="Day" value={s.day} onChange={(e) => setSlot(i, { day: Number(e.target.value) })} sx={{ minWidth: 140 }}>
                  {DAY_NAMES.map((d, k) => <MenuItem key={d} value={k}>{d}</MenuItem>)}
                </TextField>
                <TextField size="small" type="time" label="Start" value={s.start} onChange={(e) => setSlot(i, { start: e.target.value })}
                  slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 130 }} />
                <TextField size="small" type="number" label="Minutes" value={s.duration_minutes}
                  onChange={(e) => setSlot(i, { duration_minutes: e.target.value })} sx={{ width: 110 }} />
                <ToggleButtonGroup size="small" exclusive value={s.mode} onChange={(_, v) => v && setSlot(i, { mode: v })}>
                  <ToggleButton value="in_person" sx={{ gap: 0.5 }}><MeetingRoomRoundedIcon fontSize="small" /> In person</ToggleButton>
                  <ToggleButton value="online" sx={{ gap: 0.5 }}><VideocamRoundedIcon fontSize="small" /> Online</ToggleButton>
                </ToggleButtonGroup>
                {s.mode === "in_person" && (
                  <TextField size="small" label="Room" value={s.location} onChange={(e) => setSlot(i, { location: e.target.value })}
                    placeholder="A101" sx={{ flexGrow: 1, minWidth: 120 }} />
                )}
                <Box sx={{ flexGrow: s.mode === "online" ? 1 : 0 }} />
                <IconButton color="error" onClick={() => setSlots((all) => all.filter((_, j) => j !== i))}>
                  <DeleteOutlineRoundedIcon />
                </IconButton>
              </Stack>
            </Paper>
          ))}
          <Box>
            <Button startIcon={<AddRoundedIcon />} onClick={() => setSlots((all) => [...all, blank()])} disabled={slots.length >= 10}>
              Add a weekly class
            </Button>
          </Box>

          <Box>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>Remind students before every class</Typography>
            <Stack direction="row" sx={{ flexWrap: "wrap" }}>
              {[[1440, "1 day before"], [180, "3 hours before"], [10, "10 minutes before"]].map(([v, label]) => (
                <FormControlLabel key={v} label={label} control={
                  <Checkbox size="small" checked={reminders.includes(v)}
                    onChange={(e) => setReminders((r) => (e.target.checked ? [...r, v] : r.filter((x) => x !== v)))} />
                } />
              ))}
            </Stack>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Keep it light for weekly classes — a class you later move online or reschedule always gets all three reminders.
            </Typography>
          </Box>

          {slots.length > 0 && policy && (
            <Alert severity="info">
              {slots.length} class{slots.length > 1 ? "es" : ""} a week × {teaching} weeks = <strong>{total} classes</strong>.
              Students may miss <strong>{allowed}</strong> ({policy.max_absence_percent}%) — one more gives NG.
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={save} disabled={saving}>
          {saving ? <CircularProgress size={20} color="inherit" /> : "Save timetable"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
