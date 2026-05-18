/**
 * AddVideoDialog — modal for adding a video LINK (no file upload).
 *
 * Props:
 *  - open (bool)
 *  - onClose ()
 *  - onAdd ({title, video_url}) → must return a Promise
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
} from "@mui/material";

export default function AddVideoDialog({ open, onClose, onAdd }) {
  const [title, setTitle] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleClose() {
    if (submitting) return;
    setTitle("");
    setVideoUrl("");
    setError(null);
    onClose();
  }

  async function handleSubmit() {
    setError(null);
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }
    if (!videoUrl.trim()) {
      setError("Video URL is required.");
      return;
    }
    setSubmitting(true);
    try {
      await onAdd({ title: title.trim(), video_url: videoUrl.trim() });
      handleClose();
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to add video.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
      <DialogTitle>Add Video Link</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            fullWidth
            autoFocus
            helperText="e.g. 'Lecture 1 — Introduction'."
          />
          <TextField
            label="Video URL"
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            fullWidth
            placeholder="https://www.youtube.com/watch?v=..."
            helperText="YouTube, Vimeo, or any direct link."
          />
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
          {submitting ? <CircularProgress size={20} color="inherit" /> : "Add"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
