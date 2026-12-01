/**
 * AdminEmailsPage — URL: /admin/emails (admin)
 *
 * - Delivery settings (mode, sender, allowed domains — never the password)
 * - Send a test email
 * - The outbox: every email with its status (queued / sent / skipped / failed), retry failed ones
 */

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  Paper,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import SendRoundedIcon from "@mui/icons-material/SendRounded";
import ReplayRoundedIcon from "@mui/icons-material/ReplayRounded";
import MarkEmailReadRoundedIcon from "@mui/icons-material/MarkEmailReadRounded";
import TerminalRoundedIcon from "@mui/icons-material/TerminalRounded";

import { api } from "../api/client";
import usePolling from "../hooks/usePolling";
import { EmptyState, PageHeader, PageSkeleton, Section } from "../components/ui";

const STATUS = {
  queued: { color: "default", label: "Queued" },
  sending: { color: "info", label: "Sending" },
  sent: { color: "success", label: "Sent" },
  skipped: { color: "warning", label: "Skipped" },
  failed: { color: "error", label: "Failed" },
};

const apiMsg = (err, fallback) => {
  const d = err?.response?.data?.detail;
  return typeof d === "string" ? d : Array.isArray(d) ? d[0]?.msg : fallback;
};

export default function AdminEmailsPage() {
  const [config, setConfig] = useState(null);
  const [emails, setEmails] = useState([]);
  const [loading, setLoading] = useState(true);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [snack, setSnack] = useState(null);

  const load = useCallback(async () => {
    try {
      const [c, e] = await Promise.all([api.get("/admin/emails/config"), api.get("/admin/emails")]);
      setConfig(c.data);
      setEmails(e.data);
    } catch (err) {
      setSnack({ severity: "error", message: apiMsg(err, "Could not load emails.") });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  usePolling(load, 10_000);

  async function sendTest() {
    setBusy(true);
    try {
      const { data } = await api.post("/admin/emails/test", { to: to.trim() });
      setSnack({ severity: "success", message: data.message });
      setTo("");
      load();
    } catch (err) {
      setSnack({ severity: "error", message: apiMsg(err, "Could not queue the email.") });
    } finally {
      setBusy(false);
    }
  }

  async function retry(id) {
    try {
      await api.post(`/admin/emails/${id}/retry`);
      load();
    } catch (err) {
      setSnack({ severity: "error", message: apiMsg(err, "Retry failed.") });
    }
  }

  if (loading) return <PageSkeleton variant="list" />;
  const consoleMode = config?.mode !== "smtp";

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <PageHeader
        eyebrow="Admin"
        title="Emails"
        description="Every email goes through an outbox and is delivered in the background, with automatic retries."
      />

      {/* ---------- settings ---------- */}
      <Paper variant="outlined" sx={{ p: 2.5, mb: 3 }}>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ justifyContent: "space-between", alignItems: { md: "center" } }}>
          <Stack spacing={0.75}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
              <Chip
                icon={consoleMode ? <TerminalRoundedIcon /> : <MarkEmailReadRoundedIcon />}
                color={consoleMode ? "warning" : "success"}
                label={consoleMode ? "Development mode — emails are printed in the backend terminal" : "Live — emails are really sent"}
              />
            </Stack>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Sender: <strong>{config?.sender || "not set"}</strong> · {config?.smtp_host}
              {!consoleMode && !config?.smtp_ready && " · ⚠ SMTP_USER / SMTP_PASSWORD missing in .env"}
            </Typography>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Real emails only go to: <strong>{config?.allowed_domains?.join(", ") || "any domain"}</strong> — anything else is skipped.
            </Typography>
          </Stack>
          <Stack direction="row" spacing={1} sx={{ minWidth: { md: 380 } }}>
            <TextField size="small" fullWidth placeholder="yourname+test@gmail.com" value={to} onChange={(e) => setTo(e.target.value)} />
            <Button variant="contained" startIcon={<SendRoundedIcon />} disabled={busy || !to.includes("@")} onClick={sendTest}>
              Test
            </Button>
          </Stack>
        </Stack>
      </Paper>

      {/* ---------- outbox ---------- */}
      <Section title="Outbox" flush>
        {emails.length === 0 ? (
          <EmptyState icon={MarkEmailReadRoundedIcon} title="No emails yet" description="Send a test email to see how delivery works." compact />
        ) : (
          <TableContainer sx={{ maxHeight: "60vh" }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 600 }}>To</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Subject</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Type</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Status</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Created</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {emails.map((e) => (
                  <TableRow key={e.id} hover>
                    <TableCell>{e.to}</TableCell>
                    <TableCell sx={{ maxWidth: 320 }}>
                      <Typography variant="body2" noWrap>{e.subject}</Typography>
                    </TableCell>
                    <TableCell><Chip size="small" variant="outlined" label={e.kind} /></TableCell>
                    <TableCell>
                      <Tooltip title={e.error || (e.attempts > 1 ? `${e.attempts} attempts` : "")}>
                        <Chip size="small" color={STATUS[e.status]?.color} label={STATUS[e.status]?.label || e.status} />
                      </Tooltip>
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>{new Date(e.created_at).toLocaleString()}</Typography>
                    </TableCell>
                    <TableCell align="right">
                      {e.status === "failed" && (
                        <Tooltip title="Retry">
                          <IconButton size="small" onClick={() => retry(e.id)}><ReplayRoundedIcon fontSize="small" /></IconButton>
                        </Tooltip>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Section>

      <Snackbar open={Boolean(snack)} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
      </Snackbar>
    </Box>
  );
}
