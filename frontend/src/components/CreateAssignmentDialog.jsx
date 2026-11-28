/**
 * CreateAssignmentDialog — instructor's "new assignment" form.
 *
 * Props:
 *  - open (bool)
 *  - onClose ()
 *  - courses: array of courses the instructor owns (for the course picker)
 *  - onCreate ({ courseId, title, dueDate, instructions, file }) → Promise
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
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import UploadFileRoundedIcon from "@mui/icons-material/UploadFileRounded";

const ATTACHMENT_ACCEPT = ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx";

// Returns "YYYY-MM-DDTHH:MM" string for use as default in datetime-local.
function defaultDueDate() {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  d.setHours(23, 59, 0, 0);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CreateAssignmentDialog({
  open,
  onClose,
  courses,
  onCreate,
}) {
  const [courseId, setCourseId] = useState("");
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [dueDate, setDueDate] = useState(defaultDueDate());
  const [file, setFile] = useState(null);
  const [maxPoints, setMaxPoints] = useState(100);
  const [allowResubmission, setAllowResubmission] = useState(true);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && courses.length > 0 && !courseId) {
      setCourseId(courses[0].id);
    }
  }, [open, courses, courseId]);

  function reset() {
    setTitle("");
    setInstructions("");
    setDueDate(defaultDueDate());
    setFile(null);
    setMaxPoints(100);
    setAllowResubmission(true);
    setError(null);
  }

  function handleClose() {
    if (submitting) return;
    reset();
    onClose();
  }

  async function handleSubmit() {
    setError(null);
    if (!courseId) {
      setError("Choose a course.");
      return;
    }
    if (title.trim().length < 2) {
      setError("Title must be at least 2 characters.");
      return;
    }
    if (!dueDate) {
      setError("Pick a due date.");
      return;
    }
    const points = Number(maxPoints);
    if (!Number.isInteger(points) || points < 1 || points > 1000) {
      setError("Max points must be a whole number between 1 and 1000.");
      return;
    }
    setSubmitting(true);
    try {
      // Convert datetime-local "YYYY-MM-DDTHH:MM" to ISO with timezone
      const isoDueDate = new Date(dueDate).toISOString();
      await onCreate({
        courseId,
        title: title.trim(),
        dueDate: isoDueDate,
        instructions: instructions.trim() || undefined,
        file: file || undefined,
        maxPoints: points,
        allowResubmission,
      });
      handleClose();
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to create assignment.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
      <DialogTitle>New Assignment</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}

          {courses.length === 0 ? (
            <Alert severity="warning">
              You don't teach any courses yet. Create a course first.
            </Alert>
          ) : (
            <TextField
              label="Course"
              select
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              fullWidth
            >
              {courses.map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  {c.title}
                </MenuItem>
              ))}
            </TextField>
          )}

          <TextField
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            fullWidth
            autoFocus
            slotProps={{ htmlInput: { maxLength: 120 } }}
          />

          <TextField
            label="Instructions (optional)"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            fullWidth
            multiline
            minRows={3}
            slotProps={{ htmlInput: { maxLength: 4000 } }}
            helperText="What should students do?"
          />

          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField
              label="Due date"
              type="datetime-local"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              fullWidth
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              label="Max points"
              type="number"
              value={maxPoints}
              onChange={(e) => setMaxPoints(e.target.value)}
              slotProps={{ htmlInput: { min: 1, max: 1000, step: 1 } }}
              sx={{ minWidth: 140 }}
            />
          </Stack>

          <FormControlLabel
            control={
              <Switch
                checked={allowResubmission}
                onChange={(e) => setAllowResubmission(e.target.checked)}
              />
            }
            label={
              <Stack>
                <Typography sx={{ fontWeight: 600 }} variant="body2">
                  Allow resubmission
                </Typography>
                <Typography sx={{ color: "text.secondary" }} variant="caption">
                  {allowResubmission
                    ? "Students can upload a new file; any previous grade is cleared."
                    : "Students get one attempt only."}
                </Typography>
              </Stack>
            }
          />

          <Stack sx={{ alignItems: "center" }} direction="row" spacing={2}>
            <Button
              variant="outlined"
              component="label"
              startIcon={<UploadFileRoundedIcon />}
            >
              {file ? "Change file" : "Attach file (optional)"}
              <input
                type="file"
                hidden
                accept={ATTACHMENT_ACCEPT}
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </Button>
            {file && (
              <Typography sx={{ color: "text.secondary" }} variant="body2" noWrap>
                {file.name}
              </Typography>
            )}
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          onClick={handleSubmit}
          variant="contained"
          disabled={submitting || courses.length === 0}
        >
          {submitting ? (
            <CircularProgress size={20} color="inherit" />
          ) : (
            "Create assignment"
          )}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
