/**
 * GradeSubmissionDialog — instructor enters a grade + feedback for one submission.
 *
 * Props:
 *  - open (bool)
 *  - onClose ()
 *  - submission: the submission being graded (or null)
 *  - maxPoints: number
 *  - onSave ({ grade, feedback }) → Promise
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
  Stack,
  TextField,
  Typography,
} from "@mui/material";

export default function GradeSubmissionDialog({
  open,
  onClose,
  submission,
  maxPoints = 100,
  onSave,
}) {
  const [grade, setGrade] = useState("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Pre-fill when opening (so re-grading shows the current values).
  useEffect(() => {
    if (open && submission) {
      setGrade(submission.grade ?? "");
      setFeedback(submission.feedback ?? "");
      setError(null);
    }
  }, [open, submission]);

  function handleClose() {
    if (saving) return;
    onClose();
  }

  async function handleSave() {
    setError(null);
    const value = Number(grade);
    if (grade === "" || Number.isNaN(value)) {
      setError("Enter a grade.");
      return;
    }
    if (value < 0 || value > maxPoints) {
      setError(`Grade must be between 0 and ${maxPoints}.`);
      return;
    }
    setSaving(true);
    try {
      await onSave({ grade: value, feedback: feedback.trim() });
      onClose();
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to save grade.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {submission?.grade != null ? "Update grade" : "Grade submission"}
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {submission && (
            <Typography sx={{ color: "text.secondary" }} variant="body2">
              Student:{" "}
              <strong>{submission.student_name || submission.student_id}</strong>
              {" · "}File: {submission.original_filename}
            </Typography>
          )}

          {error && <Alert severity="error">{error}</Alert>}

          <TextField
            label="Grade"
            type="number"
            value={grade}
            onChange={(e) => setGrade(e.target.value)}
            autoFocus
            slotProps={{ htmlInput: { min: 0, max: maxPoints, step: 0.5 }, input: {
              endAdornment: (
                <InputAdornment position="end">/ {maxPoints}</InputAdornment>
              ),
            } }}
            sx={{ maxWidth: 220 }}
          />

          <TextField
            label="Feedback (optional)"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            fullWidth
            multiline
            minRows={4}
            slotProps={{ htmlInput: { maxLength: 2000 } }}
            placeholder="What was good, and what could be improved?"
            helperText={`${feedback.length} / 2000`}
          />

          <Typography sx={{ color: "text.secondary" }} variant="caption">
            The student will be notified as soon as you save.
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={handleSave} variant="contained" disabled={saving}>
          {saving ? <CircularProgress size={20} color="inherit" /> : "Save grade"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
