/**
 * CourseRegisterPage — URL: /attendance/course/:courseId (teacher)
 *
 * Register tab:   students × classes. Click a cell to set Present / Late / Absent /
 *                 Excused (or back to automatic). Per class: QR check-in (in person),
 *                 "Everyone present" (roll call shortcut). Students close to NG are red.
 * Reports tab:    medical reports — open the file, accept or reject (student is emailed).
 */

import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Alert,
  Badge,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Menu,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import QrCode2RoundedIcon from "@mui/icons-material/QrCode2Rounded";
import DoneAllRoundedIcon from "@mui/icons-material/DoneAllRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import MeetingRoomRoundedIcon from "@mui/icons-material/MeetingRoomRounded";
import VideocamRoundedIcon from "@mui/icons-material/VideocamRounded";

import {
  getRegister, listExcuses, markAllPresent, openExcuseFile, reviewExcuse, setCell, STATE, STATUS,
} from "../api/attendance";
import { apiError } from "../api/gradebooks";
import { BackLink, EmptyState, PageHeader, PageSkeleton } from "../components/ui";

// The teacher can open QR check-in up to 15 minutes before the class (same rule as the server).
const startsSoon = (s) => new Date(s.start_time).getTime() - Date.now() <= 15 * 60_000;
const day = (d) => new Date(d).toLocaleDateString([], { day: "numeric", month: "short" });

export default function CourseRegisterPage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "reports" ? "reports" : "register";
  const [reg, setReg] = useState(null);
  const [excuses, setExcuses] = useState([]);
  const [error, setError] = useState(null);
  const [snack, setSnack] = useState(null);
  const [menu, setMenu] = useState(null);       // { anchor, row, session }
  const [reject, setReject] = useState(null);
  const [comment, setComment] = useState("");
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const [r, e] = await Promise.all([getRegister(courseId), listExcuses(courseId)]);
      setReg(r);
      setExcuses(e);
      setError(null);
    } catch (err) {
      setError(apiError(err, "Could not load the register."));
    }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);

  async function act(fn, ok) {
    try {
      await fn();
      if (ok) setSnack({ severity: "success", message: ok });
      await load();
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Action failed.") });
    }
  }

  if (!reg && !error) return <PageSkeleton variant="list" />;
  if (!reg) return <Alert severity="error">{error}</Alert>;

  // Columns: classes that started (newest last) — upcoming ones only when asked.
  const started = reg.sessions.filter((s) => s.state !== "upcoming" || startsSoon(s));
  const cols = showAll ? reg.sessions : started;
  const notRecorded = started.filter((s) => s.state === "over" && !s.recorded);

  function exportCsv() {
    const head = ["Student", "Email", ...cols.map((s) => `${day(s.start_time)} ${s.title}`), "Absences", "Allowed", "State"];
    const lines = reg.rows.map((r) => [r.name, r.email, ...cols.map((s) => STATUS[r.cells[s.id]]?.label || ""),
      r.summary.absences, r.summary.allowed, r.summary.state]);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = `attendance-${reg.course_title.replace(/\W+/g, "-")}.csv`;
    a.click();
  }

  const pending = excuses.filter((e) => e.status === "pending").length;

  return (
    <>
      <BackLink onClick={() => navigate("/attendance")}>Attendance</BackLink>
      <PageHeader title={reg.course_title}
        description={`Absence limit ${reg.max_absence_percent}% · every ${reg.lates_per_absence} lates = 1 absence · excused don't count`}
        actions={<Button startIcon={<DownloadRoundedIcon />} onClick={exportCsv}>Export CSV</Button>} />

      <Tabs value={tab} onChange={(_, v) => setParams(v === "reports" ? { tab: "reports" } : {})} sx={{ mb: 2 }}>
        <Tab value="register" label="Register" />
        <Tab value="reports" label={<Badge color="warning" badgeContent={pending} sx={{ pr: pending ? 1.5 : 0 }}>Medical reports</Badge>} />
      </Tabs>

      {tab === "register" && (
        <>
          {notRecorded.length > 0 && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              {notRecorded.length} past class{notRecorded.length > 1 ? "es were" : " was"} not recorded — they don't count until you
              mark attendance (column with “–”). Use “Everyone present” and then mark the absent students.
            </Alert>
          )}
          {reg.sessions.length === 0 ? (
            <EmptyState title="No classes yet" description="Set the weekly timetable on the course page — the classes appear here." />
          ) : (
            <Paper variant="outlined" sx={{ overflow: "auto" }}>
              <Box component="table" sx={{ borderCollapse: "collapse", minWidth: "100%", "& td, & th": { borderBottom: 1, borderColor: "divider", px: 1, py: 0.75, whiteSpace: "nowrap" } }}>
                <thead>
                  <tr>
                    <Box component="th" sx={{ textAlign: "left", position: "sticky", left: 0, bgcolor: "background.paper", zIndex: 1 }}>Student</Box>
                    <th>Absences</th>
                    {cols.map((s) => (
                      <Box component="th" key={s.id} sx={{ fontWeight: 500, fontSize: 12, color: s.recorded || s.state !== "over" ? "text.primary" : "warning.main" }}>
                        <Stack spacing={0.25} sx={{ alignItems: "center" }}>
                          <Stack direction="row" spacing={0.25} sx={{ alignItems: "center" }}>
                            {s.mode === "online" ? <VideocamRoundedIcon sx={{ fontSize: 14 }} /> : <MeetingRoomRoundedIcon sx={{ fontSize: 14 }} />}
                            <span>{day(s.start_time)}</span>
                          </Stack>
                          {(s.state !== "upcoming" || startsSoon(s)) && (
                            <Stack direction="row">
                              {s.mode === "in_person" && s.state !== "over" && (
                                <Tooltip title={s.checkin_open ? "Check-in is open — show the QR" : "Start QR check-in"}>
                                  <IconButton size="small" color={s.checkin_open ? "success" : "primary"} onClick={() => navigate(`/checkin-screen/${s.id}`)}>
                                    <QrCode2RoundedIcon sx={{ fontSize: 18 }} />
                                  </IconButton>
                                </Tooltip>
                              )}
                              <Tooltip title="Everyone without a record is present">
                                <IconButton size="small" disabled={s.state === "upcoming"} onClick={() => window.confirm(`Mark everyone without a record as present for ${s.title}?`) &&
                                  act(() => markAllPresent(s.id), "Marked present — now fix the absent ones.")}>
                                  <DoneAllRoundedIcon sx={{ fontSize: 18 }} />
                                </IconButton>
                              </Tooltip>
                            </Stack>
                          )}
                        </Stack>
                      </Box>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {reg.rows.map((r) => (
                    <tr key={r.student_id}>
                      <Box component="td" sx={{ position: "sticky", left: 0, bgcolor: "background.paper", zIndex: 1 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.name}</Typography>
                        <Typography variant="caption" sx={{ color: "text.secondary" }}>{r.email}</Typography>
                      </Box>
                      <Box component="td" sx={{ textAlign: "center" }}>
                        <Chip size="small" color={STATE[r.summary.state].color} variant={r.summary.state === "ok" ? "outlined" : "filled"}
                          label={r.summary.state === "ng" ? `NG · ${r.summary.absences}/${r.summary.allowed}` : `${r.summary.absences}/${r.summary.allowed}`} />
                      </Box>
                      {cols.map((s) => {
                        const st = STATUS[r.cells[s.id]] || STATUS.upcoming;
                        return (
                          <Box component="td" key={s.id} sx={{ textAlign: "center" }}>
                            <Chip size="small" label={st.short || "·"} color={st.color} variant={["present", "late", "absent", "partial", "excused"].includes(r.cells[s.id]) ? "filled" : "outlined"}
                              title={st.label} disabled={s.state === "upcoming"}
                              onClick={(e) => setMenu({ anchor: e.currentTarget, row: r, session: s })}
                              sx={{ minWidth: 34, cursor: "pointer" }} />
                          </Box>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </Box>
            </Paper>
          )}
          <Stack direction="row" spacing={1} sx={{ mt: 1.5, alignItems: "center", flexWrap: "wrap", gap: 1 }}>
            {["present", "late", "absent", "excused", "not_recorded"].map((k) => (
              <Chip key={k} size="small" color={STATUS[k].color} label={`${STATUS[k].short} ${STATUS[k].label}`} variant="outlined" />
            ))}
            {reg.sessions.length > started.length && (
              <Button size="small" onClick={() => setShowAll((v) => !v)}>{showAll ? "Hide upcoming classes" : `Show upcoming classes too (${reg.sessions.length - started.length})`}</Button>
            )}
          </Stack>

          <Menu anchorEl={menu?.anchor} open={Boolean(menu)} onClose={() => setMenu(null)}>
            {menu && <MenuItem disabled dense>{menu.row.name} · {day(menu.session.start_time)}</MenuItem>}
            {["present", "late", "absent", "excused"].map((k) => (
              <MenuItem key={k} onClick={() => {
                const m = menu; setMenu(null);
                act(() => setCell(m.session.id, m.row.student_id, k), `${m.row.name}: ${STATUS[k].label}.`);
              }}>
                <Chip size="small" color={STATUS[k].color} label={STATUS[k].short} sx={{ mr: 1, minWidth: 30 }} /> {STATUS[k].label}
              </MenuItem>
            ))}
            <MenuItem onClick={() => { const m = menu; setMenu(null); act(() => setCell(m.session.id, m.row.student_id, null), "Back to automatic."); }}>
              <em>Automatic (QR / online)</em>
            </MenuItem>
          </Menu>
        </>
      )}

      {tab === "reports" && (
        <Stack spacing={1.5}>
          {excuses.length === 0 && <EmptyState title="No medical reports" description="When a student sends one, you get an email and it shows here." />}
          {excuses.map((e) => (
            <Paper key={e.id} variant="outlined" sx={{ p: 2 }}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: { sm: "center" } }}>
                <Box sx={{ flexGrow: 1 }}>
                  <Typography sx={{ fontWeight: 600 }}>{e.student_name}</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {e.session_title} · {day(e.session_start)} · sent {new Date(e.created_at).toLocaleString()}
                  </Typography>
                  {e.note && <Typography variant="body2" sx={{ mt: 0.5 }}>“{e.note}”</Typography>}
                  {e.review_comment && <Typography variant="caption" sx={{ color: "error.main" }}>Your comment: {e.review_comment}</Typography>}
                </Box>
                <Button size="small" onClick={() => openExcuseFile(e.id)}>Open {e.filename.toLowerCase().endsWith(".pdf") ? "PDF" : "photo"}</Button>
                {e.status === "pending" ? (
                  <>
                    <Button size="small" variant="contained" color="success" onClick={() => act(() => reviewExcuse(e.id, true), "Accepted — the absence no longer counts. The student was emailed.")}>Accept</Button>
                    <Button size="small" color="error" onClick={() => { setReject(e); setComment(""); }}>Reject…</Button>
                  </>
                ) : (
                  <Chip size="small" color={e.status === "approved" ? "success" : "error"} label={e.status === "approved" ? "Accepted" : "Rejected"} />
                )}
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}

      <Dialog open={Boolean(reject)} onClose={() => setReject(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Reject the report?</DialogTitle>
        <DialogContent dividers>
          <TextField autoFocus fullWidth multiline minRows={3} label="Why? (the student sees this)" value={comment}
            onChange={(e) => setComment(e.target.value)} placeholder="e.g. The date on the report doesn't match the class." />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReject(null)}>Cancel</Button>
          <Button color="error" variant="contained" disabled={!comment.trim()}
            onClick={async () => { const r = reject; setReject(null); await act(() => reviewExcuse(r.id, false, comment.trim()), "Rejected — the student was emailed."); }}>
            Reject
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
      </Snackbar>
    </>
  );
}
