/**
 * SubmitAssignmentDialog — student's "submit your work" form.
 *
 * Props:
 *  - open (bool)
 *  - onClose ()
 *  - assignmentTitle: string (display only)
 *  - hasPrevious (bool): warn if this replaces an existing submission
 *  - onSubmit (file) → Promise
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
  Stack,
  Typography,
} from "@mui/material";
import UploadFileRoundedIcon from "@mui/icons-material/UploadFileRounded";

const ACCEPT = ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip";

export default function SubmitAssignmentDialog({
  open,
  onClose,
  assignmentTitle,
  hasPrevious = false,
  onSubmit,
}) {
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleClose() {
    if (submitting) return;
    setFile(null);
    setError(null);
    onClose();
  }

  async function handleSubmit() {
    setError(null);
    if (!file) {
      setError("Please choose a file to submit.");
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(file);
      handleClose();
    } catch (err) {
      setError(err.response?.data?.detail || "Submission failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {hasPrevious ? "Re-submit Assignment" : "Submit Assignment"}
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <Typography sx={{ color: "text.secondary" }} variant="body2">
            For: <strong>{assignmentTitle}</strong>
          </Typography>

          {hasPrevious && (
            <Alert severity="warning">
              You've already submitted this assignment. Uploading a new file
              will <strong>replace</strong> your previous submission.
            </Alert>
          )}

          {error && <Alert severity="error">{error}</Alert>}

          <Button
            variant="outlined"
            component="label"
            startIcon={<UploadFileRoundedIcon />}
            sx={{ alignSelf: "flex-start" }}
          >
            {file ? file.name : "Choose file"}
            <input
              type="file"
              hidden
              accept={ACCEPT}
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </Button>

          <Typography sx={{ color: "text.secondary" }} variant="caption">
            Allowed: PDF, Word, PowerPoint, Excel, ZIP. Max 10 MB.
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
          ) : hasPrevious ? (
            "Replace submission"
          ) : (
            "Submit"
          )}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
