/**
 * CreateLiveSessionDialog — instructor schedules a live session.
 *
 * Fields: title, description (optional), start (datetime-local),
 *         duration in minutes, meeting URL.
 */

import { useState } from "react";
import {
  Alert,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import LinkRoundedIcon from "@mui/icons-material/LinkRounded";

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

export default function CreateLiveSessionDialog({ open, onClose, onCreate }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startTime, setStartTime] = useState(defaultStart());
  const [duration, setDuration] = useState(60);
  const [meetingUrl, setMeetingUrl] = useState("");
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function reset() {
    setTitle("");
    setDescription("");
    setStartTime(defaultStart());
    setDuration(60);
    setMeetingUrl("");
    setError(null);
  }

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
    if (startMs <= Date.now() + 60_000) {
      setError(
        "Start time must be in the future. Pick at least a few minutes from now.",
      );
      return;
    }
    if (!meetingUrl.trim().match(/^https?:\/\//)) {
      setError("Meeting URL must start with http:// or https://");
      return;
    }
    setSubmitting(true);
    try {
      // Convert datetime-local "YYYY-MM-DDTHH:MM" (local time) to ISO UTC.
      const isoStart = new Date(startTime).toISOString();
      await onCreate({
        title: title.trim(),
        description: description.trim() || undefined,
        start_time: isoStart,
        duration_minutes: duration,
        meeting_url: meetingUrl.trim(),
      });
      handleClose();
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to schedule session.");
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
      <DialogTitle>Schedule Live Session</DialogTitle>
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

          <TextField
            label="Meeting URL"
            value={meetingUrl}
            onChange={(e) => setMeetingUrl(e.target.value)}
            fullWidth
            placeholder="https://us02web.zoom.us/j/123..."
            slotProps={{ input: {
              startAdornment: (
                <InputAdornment position="start">
                  <LinkRoundedIcon fontSize="small" color="action" />
                </InputAdornment>
              ),
            } }}
            helperText="Paste a Zoom, Google Meet, Teams or any video-call link."
          />

          <Typography sx={{ color: "text.secondary" }} variant="caption">
            All enrolled students will get a notification when you save.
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
            "Schedule"
          )}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
