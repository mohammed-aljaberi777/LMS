/**
 * MyCourseAttendancePage — URL: /attendance/:courseId (student)
 *
 * Summary (absences, allowed, remaining, state) + every class of the term:
 *   - a class with check-in open → type the 6-digit code from the screen
 *   - a missed class → "Send medical report" (photo or PDF) → the teacher reviews it
 */

import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import MedicalInformationRoundedIcon from "@mui/icons-material/MedicalInformationRounded";
import QrCodeScannerRoundedIcon from "@mui/icons-material/QrCodeScannerRounded";
import MeetingRoomRoundedIcon from "@mui/icons-material/MeetingRoomRounded";
import VideocamRoundedIcon from "@mui/icons-material/VideocamRounded";

import { checkIn, getMyCourseAttendance, openExcuseFile, sendExcuse, STATE, STATUS } from "../api/attendance";
import { apiError } from "../api/gradebooks";
import { BackLink, PageHeader, PageSkeleton } from "../components/ui";
import { AbsenceBar, SummaryLine } from "./AttendancePage";

const EXCUSE = { pending: ["Report sent — waiting", "warning"], approved: ["Report accepted", "success"], rejected: ["Report rejected", "error"] };

export default function MyCourseAttendancePage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [snack, setSnack] = useState(null);
  const [code, setCode] = useState({});
  const [excuseFor, setExcuseFor] = useState(null);
  const [file, setFile] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getMyCourseAttendance(courseId));
    } catch (err) {
      setError(apiError(err, "Could not load your attendance."));
    }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);

  async function doCheckIn(k) {
    setBusy(true);
    try {
      const r = await checkIn(k.session_id, { code: code[k.session_id] });
      setSnack({ severity: r.status === "late" ? "warning" : "success", message: r.message });
      await load();
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Check-in failed.") });
    } finally {
      setBusy(false);
    }
  }

  async function doExcuse() {
    setBusy(true);
    try {
      await sendExcuse(excuseFor.session_id, file, note.trim());
      setSnack({ severity: "success", message: "Report sent — your teacher has been emailed." });
      setExcuseFor(null);
      await load();
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Could not send the report.") });
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) return <PageSkeleton variant="detail" />;
  if (!data) return <Alert severity="error">{error}</Alert>;
  const s = data.summary;
  const past = data.classes.filter((k) => k.status !== "upcoming");
  const upcoming = data.classes.filter((k) => k.status === "upcoming").length;

  return (
    <>
      <BackLink onClick={() => navigate("/attendance")}>Attendance</BackLink>
      <PageHeader title={data.course_title} description={`Up to ${data.max_absence_percent}% absence allowed · every ${data.lates_per_absence} lates count as one absence`} />

      <Paper sx={{ p: 3, mb: 3 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1.5 }}>
          <Typography variant="h6" sx={{ flexGrow: 1 }}><SummaryLine summary={s} /></Typography>
          <Chip color={STATE[s.state].color} label={STATE[s.state].label} />
        </Stack>
        <AbsenceBar summary={s} />
        <Stack direction="row" spacing={1} sx={{ mt: 2, flexWrap: "wrap", gap: 1 }}>
          <Chip size="small" variant="outlined" label={`Present ${s.present}`} color="success" />
          <Chip size="small" variant="outlined" label={`Late ${s.late}`} color="warning" />
          <Chip size="small" variant="outlined" label={`Absent ${s.absent}`} color="error" />
          <Chip size="small" variant="outlined" label={`Excused ${s.excused}`} color="secondary" />
          <Chip size="small" variant="outlined" label={`${s.held} of ${s.total_classes} classes so far`} />
        </Stack>
        {s.late_hint && <Typography variant="caption" sx={{ display: "block", mt: 1, color: "text.secondary" }}>{s.late_hint}.</Typography>}
        {s.state === "warning" && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            You can miss only <strong>{s.remaining}</strong> more class{s.remaining === 1 ? "" : "es"}. One more than that means NG.
          </Alert>
        )}
        {s.state === "ng" && <Alert severity="error" sx={{ mt: 2 }}>You exceeded the absence limit — your final grade in this course will be NG.</Alert>}
      </Paper>

      <Typography variant="subtitle2" sx={{ mb: 1, color: "text.secondary" }}>
        Classes ({past.length} so far{upcoming ? ` · ${upcoming} to come` : ""})
      </Typography>
      <Stack spacing={1}>
        {[...past].reverse().map((k) => {
          const st = STATUS[k.status];
          return (
            <Paper key={k.session_id} variant="outlined" sx={{ p: 1.75 }}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: { sm: "center" } }}>
                {k.mode === "online" ? <VideocamRoundedIcon color="action" /> : <MeetingRoomRoundedIcon color="action" />}
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{k.title}</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {new Date(k.start_time).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                    {k.location ? ` · ${k.location}` : k.mode === "online" ? " · online" : ""}
                    {k.minutes != null && k.mode === "online" && k.status !== "not_recorded" ? ` · ${k.minutes} min` : ""}
                  </Typography>
                </Box>
                {k.checkin_open && k.status !== "present" && k.status !== "late" && (
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                    <TextField size="small" placeholder="6-digit code" value={code[k.session_id] || ""}
                      onChange={(e) => setCode((c) => ({ ...c, [k.session_id]: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
                      slotProps={{ htmlInput: { inputMode: "numeric", style: { fontFamily: "monospace", letterSpacing: 3, width: 100 } } }} />
                    <Button variant="contained" size="small" startIcon={<QrCodeScannerRoundedIcon />} disabled={busy || (code[k.session_id] || "").length !== 6}
                      onClick={() => doCheckIn(k)}>
                      Check in
                    </Button>
                  </Stack>
                )}
                {k.excuse && (
                  <Chip size="small" variant="outlined" color={EXCUSE[k.excuse.status][1]} label={EXCUSE[k.excuse.status][0]}
                    onClick={() => openExcuseFile(k.excuse.id)} title={k.excuse.review_comment || ""} />
                )}
                {k.can_excuse && (
                  <Button size="small" startIcon={<MedicalInformationRoundedIcon />} onClick={() => { setExcuseFor(k); setFile(null); setNote(""); }}>
                    {k.excuse?.status === "rejected" ? "Send again" : "Medical report"}
                  </Button>
                )}
                <Chip size="small" color={st.color} variant={k.counts ? "filled" : "outlined"} label={st.label} />
              </Stack>
              {k.excuse?.status === "rejected" && k.excuse.review_comment && (
                <Typography variant="caption" sx={{ color: "error.main", display: "block", mt: 0.5 }}>Teacher: {k.excuse.review_comment}</Typography>
              )}
            </Paper>
          );
        })}
        {past.length === 0 && <Typography sx={{ color: "text.secondary" }}>No classes yet.</Typography>}
      </Stack>

      <Dialog open={Boolean(excuseFor)} onClose={() => !busy && setExcuseFor(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Medical report</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ mb: 2 }}>
            For <strong>{excuseFor?.title}</strong>. Your teacher gets an email and decides. If accepted, this absence won't count.
          </Typography>
          <Button variant="outlined" component="label" fullWidth>
            {file ? file.name : "Choose a photo or PDF"}
            <input hidden type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </Button>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>JPEG, PNG, WebP or PDF · max 5 MB. Only you and your teacher can see it.</Typography>
          <TextField fullWidth multiline minRows={2} label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} sx={{ mt: 2 }}
            slotProps={{ htmlInput: { maxLength: 500 } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setExcuseFor(null)} disabled={busy}>Cancel</Button>
          <Button variant="contained" disabled={busy || !file} onClick={doExcuse}>Send</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={Boolean(snack)} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
      </Snackbar>
    </>
  );
}
