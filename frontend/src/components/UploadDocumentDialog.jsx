/**
 * UploadDocumentDialog — modal for uploading a document material.
 *
 * Props:
 *  - open (bool)
 *  - onClose ()
 *  - onUpload ({title, file}) → must return a Promise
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
  TextField,
  Typography,
} from "@mui/material";
import UploadFileRoundedIcon from "@mui/icons-material/UploadFileRounded";

const ACCEPTED_EXTENSIONS = ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx";

export default function UploadDocumentDialog({ open, onClose, onUpload }) {
  const [title, setTitle] = useState("");
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleClose() {
    if (submitting) return;
    setTitle("");
    setFile(null);
    setError(null);
    onClose();
  }

  async function handleSubmit() {
    setError(null);
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }
    if (!file) {
      setError("Please choose a file.");
      return;
    }
    setSubmitting(true);
    try {
      await onUpload({ title: title.trim(), file });
      handleClose();
    } catch (err) {
      setError(err.response?.data?.detail || "Upload failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
      <DialogTitle>Upload Document</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}

          <TextField
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            fullWidth
            autoFocus
            helperText="A short, recognisable name (e.g. 'Week 1 — Variables')."
          />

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
              accept={ACCEPTED_EXTENSIONS}
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </Button>

          <Typography sx={{ color: "text.secondary" }} variant="caption">
            Allowed types: PDF, Word (.doc/.docx), PowerPoint (.ppt/.pptx),
            Excel (.xls/.xlsx). Max 10 MB.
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
          {submitting ? <CircularProgress size={20} color="inherit" /> : "Upload"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
