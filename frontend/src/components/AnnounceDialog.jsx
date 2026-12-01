/**
 * AnnounceDialog — instructor sends a message to all enrolled students.
 *
 * Props:
 *  - open (bool)
 *  - onClose ()
 *  - courseTitle (string) — for display
 *  - onSend ({ message, sendEmail, subject }) → Promise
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
  FormControlLabel,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import CampaignRoundedIcon from "@mui/icons-material/CampaignRounded";
import MailOutlineRoundedIcon from "@mui/icons-material/MailOutlineRounded";

const MAX_LENGTH = 2000;

export default function AnnounceDialog({
  open,
  onClose,
  courseTitle,
  onSend,
}) {
  const [message, setMessage] = useState("");
  const [sendEmail, setSendEmail] = useState(false);
  const [subject, setSubject] = useState("");
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleClose() {
    if (submitting) return;
    setMessage("");
    setSubject("");
    setSendEmail(false);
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
      await onSend({ message: trimmed, sendEmail, subject: subject.trim() || null });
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
          this as a notification{sendEmail ? " and by email" : ""}.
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

        <Box sx={{ mt: 2, p: 1.5, border: 1, borderColor: sendEmail ? "primary.main" : "divider", borderRadius: 2 }}>
          <FormControlLabel
            control={<Switch checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />}
            label={
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <MailOutlineRoundedIcon fontSize="small" color={sendEmail ? "primary" : "action"} />
                <span>Also send by email</span>
              </Box>
            }
          />
          {sendEmail && (
            <>
              <TextField
                label="Email subject (optional)"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                fullWidth
                size="small"
                sx={{ mt: 1.5 }}
                placeholder="Quiz next week"
                slotProps={{ htmlInput: { maxLength: 120 } }}
              />
              <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>
                Each student gets their own email. Replies come back to your email address.
              </Typography>
            </>
          )}
        </Box>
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
