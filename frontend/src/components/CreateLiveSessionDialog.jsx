/**
 * CreateLiveSessionDialog — instructor schedules a live session.
 *
 * Fields: title, description (optional), start (datetime-local), duration,
 *         and WHERE the class happens:
 *           - Online  → link generated automatically (Jitsi) or the teacher's own link
 *           - In person → a location (building / room)
 */

import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import LinkRoundedIcon from "@mui/icons-material/LinkRounded";
import VideocamRoundedIcon from "@mui/icons-material/VideocamRounded";
import MeetingRoomRoundedIcon from "@mui/icons-material/MeetingRoomRounded";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import PlaceRoundedIcon from "@mui/icons-material/PlaceRounded";
import NotificationsActiveRoundedIcon from "@mui/icons-material/NotificationsActiveRounded";

const REMINDER_OPTIONS = [
  { value: 1440, label: "1 day before" },
  { value: 180, label: "3 hours before" },
  { value: 10, label: "10 minutes before" },
];

function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultStart() {
  // tomorrow at 9 PM local time
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(21, 0, 0, 0);
  return toLocalInputValue(d);
}

// "now + 5 minutes" — used as the input's `min` attribute so the browser
// itself blocks past times.
function minAllowedStart() {
  const d = new Date(Date.now() + 5 * 60_000);
  return toLocalInputValue(d);
}

const DURATIONS = [
  { value: 30, label: "30 minutes" },
  { value: 45, label: "45 minutes" },
  { value: 60, label: "1 hour" },
  { value: 90, label: "1.5 hours" },
  { value: 120, label: "2 hours" },
  { value: 180, label: "3 hours" },
];

/**
 * Also used to EDIT a session: pass `session` (the existing one) and `onSave`.
 * Students are notified automatically when the time changes.
 */
export default function CreateLiveSessionDialog({ open, onClose, onCreate, session = null, onSave }) {
  const editing = Boolean(session);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startTime, setStartTime] = useState(defaultStart());
  const [duration, setDuration] = useState(60);
  const [mode, setMode] = useState("online"); // online | in_person
  const [linkMode, setLinkMode] = useState("auto"); // auto | custom
  const [meetingUrl, setMeetingUrl] = useState("");
  const [location, setLocation] = useState("");
  const [reminders, setReminders] = useState([1440, 180, 10]);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function reset() {
    setTitle("");
    setDescription("");
    setStartTime(defaultStart());
    setDuration(60);
    setMode("online");
    setLinkMode("auto");
    setMeetingUrl("");
    setLocation("");
    setReminders([1440, 180, 10]);
    setError(null);
  }

  // Editing: fill the form with the session's current values.
  useEffect(() => {
    if (!open || !session) return;
    setTitle(session.title || "");
    setDescription(session.description || "");
    setStartTime(toLocalInputValue(new Date(session.start_time)));
    setDuration(session.duration_minutes);
    setMode(session.mode || "online");
    setLinkMode(session.link_mode || "custom");
    setMeetingUrl(session.link_mode === "custom" ? session.meeting_url || "" : "");
    setLocation(session.location || "");
    setReminders(session.reminders || []);
    setError(null);
  }, [open, session]);

  function handleClose() {
    if (submitting) return;
    reset();
    onClose();
  }

  async function handleSubmit() {
    setError(null);
    if (title.trim().length < 2) {
      setError("Title must be at least 2 characters.");
      return;
    }
    if (!startTime) {
      setError("Pick a date and time.");
      return;
    }
    // Block past or "right now" times — must be at least 1 minute in the future.
    const startMs = new Date(startTime).getTime();
    if (Number.isNaN(startMs)) {
      setError("Invalid date/time.");
      return;
    }
    const startChanged = !editing || new Date(session.start_time).getTime() !== startMs;
    if (startChanged && startMs <= Date.now() + 60_000) {
      setError(
        "Start time must be in the future. Pick at least a few minutes from now.",
      );
      return;
    }
    if (mode === "online" && linkMode === "custom" && !meetingUrl.trim().match(/^https?:\/\//)) {
      setError("Meeting URL must start with http:// or https://");
      return;
    }
    if (mode === "in_person" && location.trim().length < 2) {
      setError("Add the location (building / room).");
      return;
    }
    setSubmitting(true);
    try {
      // Convert datetime-local "YYYY-MM-DDTHH:MM" (local time) to ISO UTC.
      const isoStart = new Date(startTime).toISOString();
      await (editing ? onSave : onCreate)({
        title: title.trim(),
        description: editing ? description.trim() : description.trim() || undefined,
        start_time: isoStart,
        duration_minutes: duration,
        mode,
        link_mode: linkMode,
        meeting_url: mode === "online" && linkMode === "custom" ? meetingUrl.trim() : null,
        location: mode === "in_person" ? location.trim() : null,
        reminders,
      });
      handleClose();
    } catch (err) {
      const d = err.response?.data?.detail;
      setError(typeof d === "string" ? d : Array.isArray(d) ? d[0]?.msg?.replace(/^Value error, /, "") : "Failed to schedule session.");
    } finally {
      setSubmitting(false);
    }
  }

  // Live preview of what the user picked, in their local time, with weekday.
  const previewText = (() => {
    if (!startTime) return "";
    const d = new Date(startTime);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString([], {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  })();

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
      <DialogTitle>{editing ? "Edit session" : "Schedule a session"}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}

          <TextField
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            fullWidth
            autoFocus
            slotProps={{ htmlInput: { maxLength: 120 } }}
            placeholder="e.g. Lecture 3 — Functions"
          />

          <TextField
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            fullWidth
            multiline
            minRows={2}
            slotProps={{ htmlInput: { maxLength: 2000 } }}
          />

          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField
              label="Start time"
              type="datetime-local"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              fullWidth
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: minAllowedStart() } }}
              helperText={
                previewText
                  ? `📅 ${previewText} (your local time)`
                  : "Your local time"
              }
            />
            <TextField
              label="Duration"
              select
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              sx={{ minWidth: 160 }}
            >
              {DURATIONS.map((d) => (
                <MenuItem key={d.value} value={d.value}>
                  {d.label}
                </MenuItem>
              ))}
            </TextField>
          </Stack>

          {/* ---------- where ---------- */}
          <ToggleButtonGroup exclusive fullWidth value={mode} onChange={(_, v) => {
            if (!v) return;
            // An in-person class that suddenly moves online: remind students fully (they need to notice!).
            if (editing && v === "online" && session.mode === "in_person") setReminders([1440, 180, 10]);
            setMode(v);
          }}>
            <ToggleButton value="online" sx={{ gap: 1 }}><VideocamRoundedIcon fontSize="small" /> Online</ToggleButton>
            <ToggleButton value="in_person" sx={{ gap: 1 }}><MeetingRoomRoundedIcon fontSize="small" /> In person</ToggleButton>
          </ToggleButtonGroup>

          {mode === "online" ? (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <RadioGroup value={linkMode} onChange={(e) => setLinkMode(e.target.value)}>
                <FormControlLabel value="auto" control={<Radio size="small" />}
                  label={<Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                    <AutoAwesomeRoundedIcon fontSize="small" color="primary" />
                    <span><strong>Generate the link for me</strong> (recommended)</span>
                  </Stack>} />
                {linkMode === "auto" && (
                  <Typography variant="caption" sx={{ color: "text.secondary", ml: 4, mb: 1 }}>
                    A private Jitsi room is created when you save — nothing to install. Students join from the browser;
                    the class starts when you join (sign in with Google or GitHub on Jitsi).
                  </Typography>
                )}
                <FormControlLabel value="custom" control={<Radio size="small" />} label="Use my own link (Zoom, Google Meet, Teams…)" />
              </RadioGroup>
              {linkMode === "custom" && (
                <TextField
                  label="Meeting URL"
                  value={meetingUrl}
                  onChange={(e) => setMeetingUrl(e.target.value)}
                  fullWidth
                  sx={{ mt: 1.5 }}
                  placeholder="https://us02web.zoom.us/j/123..."
                  slotProps={{ input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <LinkRoundedIcon fontSize="small" color="action" />
                      </InputAdornment>
                    ),
                  } }}
                />
              )}
            </Paper>
          ) : (
            <TextField
              label="Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              fullWidth
              placeholder="e.g. Building B · Room 204"
              slotProps={{
                htmlInput: { maxLength: 200 },
                input: { startAdornment: <InputAdornment position="start"><PlaceRoundedIcon fontSize="small" color="action" /></InputAdornment> },
              }}
            />
          )}

          {/* ---------- reminders ---------- */}
          <Paper variant="outlined" sx={{ p: 1.5 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
              <NotificationsActiveRoundedIcon fontSize="small" color="primary" />
              <Typography variant="body2" sx={{ fontWeight: 600 }}>Reminders (notification + email)</Typography>
            </Stack>
            <Stack direction="row" sx={{ flexWrap: "wrap" }}>
              {REMINDER_OPTIONS.map((o) => (
                <FormControlLabel
                  key={o.value}
                  control={
                    <Checkbox
                      size="small"
                      checked={reminders.includes(o.value)}
                      onChange={(e) =>
                        setReminders((r) => (e.target.checked ? [...r, o.value] : r.filter((x) => x !== o.value)))
                      }
                    />
                  }
                  label={<Typography variant="body2">{o.label}</Typography>}
                />
              ))}
            </Stack>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Sent to every student and to you. Reminders whose time has already passed are skipped.
            </Typography>
          </Paper>

          <Typography sx={{ color: "text.secondary" }} variant="caption">
            {editing
              ? "If you change the time, students get a \"rescheduled\" notification and email, and reminders are recalculated."
              : "All enrolled students will get a notification when you save."}
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          onClick={handleSubmit}
          variant="contained"
          disabled={submitting}
        >
          {submitting ? (
            <CircularProgress size={20} color="inherit" />
          ) : (
            editing ? "Save changes" : "Schedule"
          )}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
