/**
 * AnnounceDialog — instructor sends a message to all enrolled students.
 *
 * Props:
 *  - open (bool)
 *  - onClose ()
 *  - courseTitle (string) — for display
 *  - onSend (message) → must return a Promise that resolves to { recipients }
 */

import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from "@mui/material";
import CampaignRoundedIcon from "@mui/icons-material/CampaignRounded";

const MAX_LENGTH = 500;

export default function AnnounceDialog({
  open,
  onClose,
  courseTitle,
  onSend,
}) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleClose() {
    if (submitting) return;
    setMessage("");
    setError(null);
    onClose();
  }

  async function handleSubmit() {
    setError(null);
    const trimmed = message.trim();
    if (trimmed.length < 2) {
      setError("Message must be at least 2 characters.");
      return;
    }
    setSubmitting(true);
    try {
      await onSend(trimmed);
      handleClose();
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to send announcement.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
      <DialogTitle>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <CampaignRoundedIcon color="info" />
          Send announcement
        </Box>
      </DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
          Everyone enrolled in <strong>{courseTitle}</strong> will receive
          this as a notification.
        </Typography>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}

        <TextField
          label="Message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          fullWidth
          autoFocus
          multiline
          minRows={4}
          slotProps={{ htmlInput: { maxLength: MAX_LENGTH } }}
          placeholder="Tomorrow we have a quiz on chapters 1–3. Bring your textbook!"
          helperText={`${message.length} / ${MAX_LENGTH}`}
        />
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
          {submitting ? <CircularProgress size={20} color="inherit" /> : "Send"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
