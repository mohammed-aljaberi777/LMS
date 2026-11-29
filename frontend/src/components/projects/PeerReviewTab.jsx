/**
 * PeerReviewTab — anonymous peer evaluation.
 *
 * Student: rate every teammate 1–5 on Contribution / Communication / Reliability
 *          (+ a private comment for the teacher). Can edit until the round closes.
 *          Never sees what others gave.
 * Teacher: open rounds, close / reopen, see averages + suggested contribution
 *          factor + comments per team, and set each student's individual factor
 *          (with a reason) → individual points = team points × factor.
 *
 * Props: project
 */

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Paper,
  Rating,
  Select,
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
import { alpha } from "@mui/material/styles";
import RateReviewRoundedIcon from "@mui/icons-material/RateReviewRounded";
import VisibilityOffRoundedIcon from "@mui/icons-material/VisibilityOffRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import LockOpenRoundedIcon from "@mui/icons-material/LockOpenRounded";
import TrendingDownRoundedIcon from "@mui/icons-material/TrendingDownRounded";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import ChatBubbleOutlineRoundedIcon from "@mui/icons-material/ChatBubbleOutlineRounded";
import HourglassEmptyRoundedIcon from "@mui/icons-material/HourglassEmptyRounded";

import { apiError } from "../../api/gradebooks";
import {
  PEER_CRITERIA,
  fromLocalInput,
  getMyPeerReview,
  getPeerResults,
  openPeerRound,
  relativeDue,
  setAdjustment,
  setPeerRoundState,
  submitPeerReviews,
  toLocalInput,
} from "../../api/projects";
import { PageSkeleton, Section } from "../ui";

const fmt = (n) => (n == null ? "—" : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

// =================================================================== student
function StudentRound({ projectId, r, onSaved, setSnack }) {
  const init = () => Object.fromEntries(r.teammates.map((t) => [t.student_id, {
    contribution: t.scores?.contribution ?? 0, communication: t.scores?.communication ?? 0,
    reliability: t.scores?.reliability ?? 0, comment: t.comment ?? "",
  }]));
  const [form, setForm] = useState(init);
  const [saving, setSaving] = useState(false);
  useEffect(() => setForm(init()), [r]); // eslint-disable-line react-hooks/exhaustive-deps

  const complete = r.teammates.every((t) => PEER_CRITERIA.every((c) => form[t.student_id]?.[c.key] >= 1));
  const open = r.round.is_open;

  async function save() {
    setSaving(true);
    try {
      onSaved(await submitPeerReviews(projectId, r.round.id, r.teammates.map((t) => ({
        ratee_id: t.student_id,
        scores: Object.fromEntries(PEER_CRITERIA.map((c) => [c.key, form[t.student_id][c.key]])),
        comment: form[t.student_id].comment.trim() || null,
      }))));
      setSnack({ severity: "success", message: "Ratings saved — thank you!" });
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Could not save your ratings.") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section
      title={r.round.title}
      icon={<RateReviewRoundedIcon color="primary" />}
      action={r.completed ? <Chip size="small" color="success" icon={<CheckCircleRoundedIcon />} label="Submitted" />
        : open ? <Chip size="small" color="warning" label="To do" /> : <Chip size="small" label="Closed" />}
    >
      <Typography variant="body2" sx={{ color: open ? "text.secondary" : "error.main", mb: 2 }}>
        {open ? `Closes ${new Date(r.round.closes_at).toLocaleString()} (${relativeDue(r.round.closes_at)}) — you can change your ratings until then.`
          : "This round is closed."}
      </Typography>
      <Stack spacing={2}>
        {r.teammates.map((t) => (
          <Paper key={t.student_id} variant="outlined" sx={{ p: 2.5 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>{t.name}</Typography>
            <Stack spacing={1}>
              {PEER_CRITERIA.map((c) => (
                <Stack key={c.key} direction={{ xs: "column", sm: "row" }} sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}>
                  <Box>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>{c.label}</Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>{c.hint}</Typography>
                  </Box>
                  <Rating value={form[t.student_id]?.[c.key] || 0} disabled={!open}
                    onChange={(_, v) => setForm((f) => ({ ...f, [t.student_id]: { ...f[t.student_id], [c.key]: v || 0 } }))} />
                </Stack>
              ))}
              <TextField size="small" multiline placeholder="Private comment for your teacher (optional)" disabled={!open}
                value={form[t.student_id]?.comment || ""} slotProps={{ htmlInput: { maxLength: 1000 } }}
                onChange={(e) => setForm((f) => ({ ...f, [t.student_id]: { ...f[t.student_id], comment: e.target.value } }))} />
            </Stack>
          </Paper>
        ))}
      </Stack>
      {open && (
        <Stack direction="row" spacing={1.5} sx={{ mt: 2, alignItems: "center" }}>
          <Button variant="contained" disabled={!complete || saving} onClick={save}>
            {saving ? <CircularProgress size={20} color="inherit" /> : r.completed ? "Update ratings" : "Submit ratings"}
          </Button>
          {!complete && <Typography variant="caption" sx={{ color: "text.secondary" }}>Give every teammate a rating in all three areas.</Typography>}
        </Stack>
      )}
    </Section>
  );
}

// =================================================================== teacher
function FactorCell({ s, onEdit }) {
  const changed = Math.abs(s.factor - 1) > 1e-9;
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", justifyContent: "center" }}>
      <Tooltip title={s.factor_reason || "Gets the full team grade"}>
        <Chip size="small" label={`${Math.round(s.factor * 100)}%`} color={changed ? (s.factor < 1 ? "error" : "success") : "default"}
          variant={changed ? "filled" : "outlined"} onClick={onEdit} clickable />
      </Tooltip>
    </Stack>
  );
}

function TeamResults({ team, totalMax, onEdit }) {
  const [openComments, setOpenComments] = useState(false);
  const comments = team.students.flatMap((s) => s.comments.map((c) => ({ ...c, about: s.name })));
  return (
    <Paper variant="outlined" sx={{ overflow: "hidden" }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", px: 2.5, py: 1.75, borderBottom: 1, borderColor: "divider" }}>
        <Typography sx={{ fontWeight: 700, flexGrow: 1 }}>{team.team_name}</Typography>
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          team average {fmt(team.team_average)} / 5 · team points {fmt(team.team_points)} / {fmt(totalMax)}
        </Typography>
      </Stack>
      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 600, pl: 2.5 }}>Student</TableCell>
              {PEER_CRITERIA.map((c) => <TableCell key={c.key} align="center" sx={{ fontWeight: 600 }}>{c.label}</TableCell>)}
              <TableCell align="center" sx={{ fontWeight: 600 }}>Overall</TableCell>
              <TableCell align="center" sx={{ fontWeight: 600 }}>Suggested</TableCell>
              <TableCell align="center" sx={{ fontWeight: 600 }}>Applied share</TableCell>
              <TableCell align="center" sx={{ fontWeight: 600, pr: 2.5 }}>Individual points</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {team.students.map((s) => (
              <TableRow key={s.student_id} hover sx={(t) => s.flag === "low_contribution" ? { bgcolor: alpha(t.palette.error.main, 0.04) } : {}}>
                <TableCell sx={{ pl: 2.5 }}>
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>{s.name}</Typography>
                    {s.flag === "low_contribution" && <Tooltip title="Teammates rated this student well below the team"><TrendingDownRoundedIcon sx={{ fontSize: 18, color: "error.main" }} /></Tooltip>}
                    {s.flag === "high_contribution" && <Tooltip title="Teammates rated this student above the team"><TrendingUpRoundedIcon sx={{ fontSize: 18, color: "success.main" }} /></Tooltip>}
                    {!s.reviewed_others && <Tooltip title="Hasn't rated their teammates yet"><HourglassEmptyRoundedIcon sx={{ fontSize: 16, color: "warning.main" }} /></Tooltip>}
                  </Stack>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>{s.ratings_received}/{s.expected_ratings} ratings received</Typography>
                </TableCell>
                {PEER_CRITERIA.map((c) => <TableCell key={c.key} align="center">{fmt(s.averages[c.key])}</TableCell>)}
                <TableCell align="center" sx={{ fontWeight: 700, color: s.flag === "low_contribution" ? "error.main" : "text.primary" }}>{fmt(s.overall)}</TableCell>
                <TableCell align="center">{s.suggested_factor == null ? "—" : `${Math.round(s.suggested_factor * 100)}%`}</TableCell>
                <TableCell align="center"><FactorCell s={s} onEdit={() => onEdit(s)} /></TableCell>
                <TableCell align="center" sx={{ pr: 2.5, fontWeight: 600 }}>{s.individual_points == null ? "—" : `${fmt(s.individual_points)} / ${fmt(totalMax)}`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {comments.length > 0 && (
        <Box sx={{ px: 2.5, py: 1.25, borderTop: 1, borderColor: "divider" }}>
          <Button size="small" startIcon={<ChatBubbleOutlineRoundedIcon />} onClick={() => setOpenComments((v) => !v)}>
            {openComments ? "Hide" : "Show"} {comments.length} private comment{comments.length > 1 ? "s" : ""}
          </Button>
          <Collapse in={openComments}>
            <Stack spacing={1} sx={{ mt: 1 }}>
              {comments.map((c, i) => (
                <Typography key={i} variant="body2"><strong>{c.rater_name}</strong> about <strong>{c.about}</strong>: “{c.comment}”</Typography>
              ))}
            </Stack>
          </Collapse>
        </Box>
      )}
    </Paper>
  );
}

// =================================================================== tab
export default function PeerReviewTab({ project }) {
  const teacher = project.can_manage;
  const [data, setData] = useState(null);
  const [roundId, setRoundId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [snack, setSnack] = useState(null);
  const [newRound, setNewRound] = useState(null); // { title, closes }
  const [edit, setEdit] = useState(null); // { student, factor, reason }
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (rid = roundId) => {
    try {
      const d = teacher ? await getPeerResults(project.id, rid) : await getMyPeerReview(project.id);
      setData(d);
      if (teacher) setRoundId(d.round_id);
      setError(null);
    } catch (err) {
      setError(apiError(err, "Could not load peer review."));
    } finally {
      setLoading(false);
    }
  }, [project.id, teacher, roundId]);

  useEffect(() => {
    load(null);
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(fn, success) {
    setBusy(true);
    try {
      const d = await fn();
      setData(d);
      if (d.round_id !== undefined) setRoundId(d.round_id);
      if (success) setSnack({ severity: "success", message: success });
      return true;
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Action failed.") });
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <PageSkeleton variant="list" />;
  if (error) return <Alert severity="error">{error}</Alert>;

  // ---------- student ----------
  if (!teacher) {
    if (data.is_individual) return <Alert severity="info">Peer review is for team projects.</Alert>;
    if (!data.has_team) return <Alert severity="warning">Join a team first — then you'll rate your teammates here.</Alert>;
    return (
      <Stack spacing={2.5}>
        <Alert severity="info" icon={<VisibilityOffRoundedIcon />}>
          <strong>Your ratings are anonymous.</strong> Your teammates never see them — only your teacher does. Be honest and fair:
          your teacher may use them to adjust individual grades.
        </Alert>
        {data.rounds.length === 0 ? (
          <Paper variant="outlined" sx={{ p: 4, textAlign: "center", color: "text.secondary" }}>
            Your teacher hasn't opened a peer review yet. You'll get a notification when it opens.
          </Paper>
        ) : (
          data.rounds.map((r) => (
            <StudentRound key={r.round.id} projectId={project.id} r={r} onSaved={setData} setSnack={setSnack} />
          ))
        )}
        <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
          {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
        </Snackbar>
      </Stack>
    );
  }

  // ---------- teacher ----------
  const current = data.rounds.find((r) => r.id === roundId);
  const defaultClose = () => {
    const d = new Date(Date.now() + 3 * 86_400_000);
    d.setHours(23, 59, 0, 0);
    return toLocalInput(d.toISOString());
  };

  return (
    <Stack spacing={2.5}>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ alignItems: { md: "center" }, justifyContent: "space-between" }}>
          {data.rounds.length ? (
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", gap: 1 }}>
              <Select size="small" value={roundId || ""} onChange={(e) => { setRoundId(e.target.value); load(e.target.value); }} sx={{ minWidth: 220 }}>
                {data.rounds.map((r) => <MenuItem key={r.id} value={r.id}>{r.title}</MenuItem>)}
              </Select>
              {current && (
                <Chip size="small" color={current.is_open ? "success" : "default"}
                  label={current.is_open ? `Open · closes ${relativeDue(current.closes_at)}` : "Closed"} />
              )}
            </Stack>
          ) : (
            <Typography sx={{ color: "text.secondary" }}>No review rounds yet.</Typography>
          )}
          <Stack direction="row" spacing={1}>
            {current && (
              <Button size="small" variant="outlined" disabled={busy}
                startIcon={current.is_open ? <LockRoundedIcon /> : <LockOpenRoundedIcon />}
                onClick={() => run(() => setPeerRoundState(project.id, current.id, current.is_open), current.is_open ? "Round closed." : "Round reopened.")}>
                {current.is_open ? "Close round" : "Reopen"}
              </Button>
            )}
            <Button size="small" variant="contained" startIcon={<AddRoundedIcon />}
              onClick={() => setNewRound({ title: data.rounds.length ? "Final peer review" : "Mid-project check-in", closes: defaultClose() })}>
              New round
            </Button>
          </Stack>
        </Stack>
      </Paper>

      <Alert severity="info" variant="outlined">
        <strong>Suggested share</strong> = the student's average ÷ their team's average (kept between 50% and 120%).
        Click a share to apply it — <strong>individual points = team points × share</strong>. Students never see who rated them.
      </Alert>

      {roundId && data.teams.map((t) => (
        <TeamResults key={t.team_id} team={t} totalMax={data.total_max_points}
          onEdit={(s) => setEdit({ student: s, factor: String(Math.round(s.factor * 100)), reason: s.factor_reason || "" })} />
      ))}

      {/* new round */}
      <Dialog open={Boolean(newRound)} onClose={() => setNewRound(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Open a peer review</DialogTitle>
        <DialogContent dividers>
          {newRound && (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <TextField label="Title" value={newRound.title} onChange={(e) => setNewRound({ ...newRound, title: e.target.value })} />
              <TextField label="Closes" type="datetime-local" value={newRound.closes} onChange={(e) => setNewRound({ ...newRound, closes: e.target.value })}
                slotProps={{ inputLabel: { shrink: true } }} />
              <Typography variant="caption" sx={{ color: "text.secondary" }}>Every team member is notified and asked to rate each teammate.</Typography>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewRound(null)}>Cancel</Button>
          <Button variant="contained" disabled={busy || !newRound?.title?.trim() || !newRound?.closes}
            onClick={async () => { if (await run(() => openPeerRound(project.id, newRound.title.trim(), fromLocalInput(newRound.closes)), "Peer review opened — students notified.")) setNewRound(null); }}>
            Open
          </Button>
        </DialogActions>
      </Dialog>

      {/* adjust factor */}
      <Dialog open={Boolean(edit)} onClose={() => setEdit(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{edit?.student.name}'s share of the team grade</DialogTitle>
        <DialogContent dividers>
          {edit && (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Peer average {fmt(edit.student.overall)} / 5 · suggested {edit.student.suggested_factor == null ? "—" : `${Math.round(edit.student.suggested_factor * 100)}%`}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                <TextField label="Share" type="number" value={edit.factor} onChange={(e) => setEdit({ ...edit, factor: e.target.value })}
                  sx={{ width: 120 }} slotProps={{ htmlInput: { min: 0, max: 150, step: 5 } }} />
                <Typography>%</Typography>
                {edit.student.suggested_factor != null && (
                  <Button size="small" onClick={() => setEdit({ ...edit, factor: String(Math.round(edit.student.suggested_factor * 100)) })}>Use suggested</Button>
                )}
                <Button size="small" onClick={() => setEdit({ ...edit, factor: "100", reason: "" })}>Reset 100%</Button>
              </Stack>
              <TextField label="Reason (required if not 100%)" multiline minRows={2} value={edit.reason}
                onChange={(e) => setEdit({ ...edit, reason: e.target.value })} placeholder="e.g. Peer reviews show very low contribution" />
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEdit(null)}>Cancel</Button>
          <Button variant="contained"
            disabled={busy || !edit || isNaN(Number(edit.factor)) || Number(edit.factor) < 0 || Number(edit.factor) > 150 || (Number(edit.factor) !== 100 && !edit.reason.trim())}
            onClick={async () => {
              if (await run(() => setAdjustment(project.id, edit.student.student_id, Number(edit.factor) / 100, edit.reason.trim() || null, roundId), "Share updated.")) setEdit(null);
            }}>
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
      </Snackbar>
    </Stack>
  );
}
