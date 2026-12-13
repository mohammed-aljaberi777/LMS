/**
 * AttendanceDialog — teacher view of who attended an online class.
 *
 * Filled automatically by JaaS webhooks (join / leave events, verified on the
 * server). The teacher can correct a student (e.g. their internet dropped);
 * the measured value stays visible next to the correction.
 *
 * Props: session (or null to close), onClose
 */

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";

import { getAttendance, setAttendance } from "../api/liveSessions";
import { apiError } from "../api/gradebooks";

const STATUS = {
  present: { label: "Present", color: "success" },
  late: { label: "Late", color: "warning" },
  partial: { label: "Partial", color: "info" },
  absent: { label: "Absent", color: "error" },
  excused: { label: "Excused", color: "secondary" },
  not_recorded: { label: "Not recorded", color: "default" },
  live: { label: "In class now", color: "primary" },
  upcoming: { label: "Upcoming", color: "default" },
};
const CHOICES = ["present", "late", "partial", "absent", "excused"];
const time = (d) => (d ? new Date(d).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—");

export default function AttendanceDialog({ session, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    setBusy(true);
    try {
      setData(await getAttendance(session.id));
      setError(null);
    } catch (err) {
      setError(apiError(err, "Could not load the attendance."));
    } finally {
      setBusy(false);
    }
  }, [session]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  async function correct(row, value) {
    const status = value === "auto" ? null : value;
    let note = null;
    if (status) {
      note = window.prompt(`Why change ${row.name} to "${STATUS[status].label}"? (optional)`, row.note || "");
      if (note === null) return; // cancelled
    }
    setBusy(true);
    try {
      setData(await setAttendance(session.id, row.student_id, status, note));
    } catch (err) {
      setError(apiError(err, "Could not save."));
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const head = ["Name", "Email", "Status", "Measured", "Minutes", "Percent", "First join", "Last leave", "Joins", "Note"];
    const lines = data.rows.map((r) => [r.name, r.email, r.status, r.auto_status, r.minutes, r.percent, time(r.first_join), time(r.last_leave), r.joins, r.note || ""]);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = `attendance-${data.title.replace(/\W+/g, "-")}.csv`;
    a.click();
  }

  return (
    <Dialog open={Boolean(session)} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>Attendance · {session?.title}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {!data ? (
          <Box sx={{ py: 6, textAlign: "center" }}><CircularProgress /></Box>
        ) : (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1, alignItems: "center" }}>
              {CHOICES.map((k) => (
                <Chip key={k} size="small" color={STATUS[k].color} variant="outlined" label={`${STATUS[k].label}: ${data.counts[k] ?? 0}`} />
              ))}
              <Typography variant="caption" sx={{ color: "text.secondary", ml: "auto !important" }}>
                You joined at {time(data.teacher_joined_at)}
              </Typography>
            </Stack>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>{data.rules}</Typography>

            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Student</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Time in class</TableCell>
                  <TableCell>Joined</TableCell>
                  <TableCell>Left</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.rows.map((r) => (
                  <TableRow key={r.student_id} hover>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.name}</Typography>
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>{r.email}</Typography>
                    </TableCell>
                    <TableCell>
                      <Select size="small" value={r.overridden ? r.status : "auto"} disabled={busy}
                        onChange={(e) => correct(r, e.target.value)} sx={{ minWidth: 150, fontSize: 13 }}
                        renderValue={() => (
                          <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                            <Chip size="small" color={STATUS[r.status].color} label={STATUS[r.status].label} />
                            {r.overridden && (
                              <Tooltip title={`Changed by you${r.note ? `: ${r.note}` : ""} — measured: ${STATUS[r.auto_status].label}`}>
                                <Typography variant="caption" sx={{ color: "text.secondary" }}>edited</Typography>
                              </Tooltip>
                            )}
                          </Stack>
                        )}>
                        <MenuItem value="auto"><em>Automatic ({STATUS[r.auto_status].label})</em></MenuItem>
                        {CHOICES.map((k) => <MenuItem key={k} value={k}>{STATUS[k].label}</MenuItem>)}
                      </Select>
                    </TableCell>
                    <TableCell align="right">
                      {r.minutes} min · {r.percent}%
                      {r.joins > 1 && (
                        <Tooltip title="Left and came back — maybe a connection problem">
                          <Typography variant="caption" sx={{ display: "block", color: "warning.main" }}>joined {r.joins}×</Typography>
                        </Tooltip>
                      )}
                    </TableCell>
                    <TableCell>{time(r.first_join)}</TableCell>
                    <TableCell>{r.first_join && !r.last_leave ? "still in class" : time(r.last_leave)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button startIcon={<RefreshRoundedIcon />} onClick={load} disabled={busy}>Refresh</Button>
        <Button startIcon={<DownloadRoundedIcon />} onClick={exportCsv} disabled={!data}>Export CSV</Button>
        <Box sx={{ flexGrow: 1 }} />
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
