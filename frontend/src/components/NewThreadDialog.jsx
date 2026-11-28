/**
 * NewThreadDialog — start a discussion.
 *
 * Props:
 *  - open, onClose
 *  - onCreate ({ title, body }) → Promise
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

export default function NewThreadDialog({ open, onClose, onCreate }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  function handleClose() {
    if (saving) return;
    setTitle("");
    setBody("");
    setError(null);
    onClose();
  }

  async function handleCreate() {
    setError(null);
    if (title.trim().length < 3) {
      setError("Title must be at least 3 characters.");
      return;
    }
    if (!body.trim()) {
      setError("Write some details so others can help.");
      return;
    }
    setSaving(true);
    try {
      await onCreate({ title: title.trim(), body: body.trim() });
      setTitle("");
      setBody("");
      onClose();
    } catch (err) {
      const d = err.response?.data?.detail;
      setError(typeof d === "string" ? d : "Could not post the discussion.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
      <DialogTitle>New discussion</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            fullWidth
            autoFocus
            placeholder="e.g. I don't understand while loops from Lecture 3"
            slotProps={{ htmlInput: { maxLength: 150 } }}
          />
          <TextField
            label="Details"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            fullWidth
            multiline
            minRows={5}
            placeholder="Explain your question. What did you try? What's confusing?"
            slotProps={{ htmlInput: { maxLength: 5000 } }}
            helperText={`${body.length} / 5000`}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} disabled={saving}>
          Cancel
        </Button>
        <Button variant="contained" onClick={handleCreate} disabled={saving}>
          {saving ? <CircularProgress size={20} color="inherit" /> : "Post"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
