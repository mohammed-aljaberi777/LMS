/**
 * SubmissionsTab — milestone work.
 *
 * Student: one card per milestone — status, due date, the team's current
 *          version (files + note + who/when), upload / replace (until the due
 *          date, never after grading), the reason when submitting is blocked.
 * Teacher: a matrix of teams × milestones + totals; click any cell to open the
 *          submission and grade it (also works for missing work, e.g. 0).
 *
 * Props: project
 */

import { useCallback, useEffect, useRef, useState } from "react";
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
import { alpha } from "@mui/material/styles";
import UploadFileRoundedIcon from "@mui/icons-material/UploadFileRounded";
import InsertDriveFileRoundedIcon from "@mui/icons-material/InsertDriveFileRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import EventRoundedIcon from "@mui/icons-material/EventRounded";

import { apiError } from "../../api/gradebooks";
import {
  STATE_META,
  downloadProjectFile,
  fileSize,
  getAllSubmissions,
  getMySubmissions,
  gradeMilestone,
  relativeDue,
  submitMilestone,
} from "../../api/projects";
import { PageSkeleton } from "../ui";
import RubricTable from "./RubricTable";

const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const MAX_FILES = 5;
const ACCEPT = ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip";

function FileList({ submission }) {
  return (
    <Stack spacing={0.75}>
      {submission.files.map((f) => (
        <Stack key={f.id} direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <InsertDriveFileRoundedIcon sx={{ fontSize: 18, color: "text.secondary" }} />
          <Typography variant="body2" sx={{ flexGrow: 1 }} noWrap>{f.filename}</Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>{fileSize(f.size)}</Typography>
          <Tooltip title="Download">
            <IconButton size="small" onClick={() => downloadProjectFile(submission.id, f)}><DownloadRoundedIcon fontSize="small" /></IconButton>
          </Tooltip>
        </Stack>
      ))}
    </Stack>
  );
}

function SubmissionMeta({ s }) {
  return (
    <Typography variant="caption" sx={{ color: "text.secondary" }}>
      Version {s.version} · by {s.submitted_by_name || "a teammate"} · {new Date(s.submitted_at).toLocaleString()}
      {s.is_late && " · late"}
    </Typography>
  );
}

// ---------------------------------------------------------------- student
function MilestoneCard({ row, projectId, onDone, setSnack }) {
  const m = row.milestone;
  const s = row.submission;
  const [files, setFiles] = useState([]);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const input = useRef(null);
  const meta = STATE_META[row.state];
  const pastDue = new Date(m.due_date).getTime() < Date.now();

  function pick(e) {
    const chosen = Array.from(e.target.files || []);
    e.target.value = "";
    setFiles((prev) => [...prev, ...chosen].slice(0, MAX_FILES));
  }

  async function submit() {
    setSaving(true);
    try {
      onDone(await submitMilestone(projectId, m.id, files, note.trim()));
      setFiles([]);
      setNote("");
      setSnack({ severity: "success", message: s ? "New version uploaded for your team." : "Submitted for your team!" });
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Upload failed.") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Paper variant="outlined" sx={(t) => ({ p: 3, borderColor: row.state === "overdue" ? "error.main" : "divider",
      bgcolor: row.state === "graded" ? alpha(t.palette.success.main, 0.03) : "background.paper" })}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ justifyContent: "space-between", alignItems: { sm: "flex-start" }, mb: 1 }}>
        <Box>
          <Typography variant="h6">{m.title}</Typography>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: pastDue ? "error.main" : "text.secondary" }}>
            <EventRoundedIcon sx={{ fontSize: 15 }} />
            <Typography variant="body2">
              Due {new Date(m.due_date).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · {relativeDue(m.due_date)} · {fmt(m.max_points)} pts
            </Typography>
          </Stack>
        </Box>
        <Chip label={meta.label} color={meta.color} variant={row.state === "open" ? "outlined" : "filled"} />
      </Stack>
      {m.description && <Typography variant="body2" sx={{ color: "text.secondary", whiteSpace: "pre-wrap", mb: 2 }}>{m.description}</Typography>}
      {m.rubric?.length > 0 && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>{s?.rubric_scores ? "How you were graded" : "How this will be graded"}</Typography>
          <RubricTable rubric={m.rubric} scores={s?.rubric_scores || undefined} />
        </Box>
      )}

      {s && (
        <Paper variant="outlined" sx={{ p: 2, mb: 2, bgcolor: "background.default" }}>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>Your team's submission</Typography>
          {s.no_submission ? (
            <Typography variant="body2" sx={{ color: "text.secondary" }}>Nothing was submitted for this milestone.</Typography>
          ) : (
            <>
              <FileList submission={s} />
              {s.note && <Typography variant="body2" sx={{ mt: 1.5, whiteSpace: "pre-wrap" }}>“{s.note}”</Typography>}
              <Box sx={{ mt: 1 }}><SubmissionMeta s={s} /></Box>
            </>
          )}
          {s.grade != null && (
            <Alert severity="success" sx={{ mt: 2 }}>
              <strong>Grade: {fmt(s.grade)} / {fmt(m.max_points)}</strong>
              {s.feedback && <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: "pre-wrap" }}>{s.feedback}</Typography>}
            </Alert>
          )}
        </Paper>
      )}

      {row.can_submit ? (
        <Box>
          <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={pick} />
          {files.length > 0 && (
            <Stack spacing={0.5} sx={{ mb: 1.5 }}>
              {files.map((f, i) => (
                <Stack key={i} direction="row" spacing={1} sx={{ alignItems: "center" }}>
                  <InsertDriveFileRoundedIcon sx={{ fontSize: 18, color: "primary.main" }} />
                  <Typography variant="body2" sx={{ flexGrow: 1 }} noWrap>{f.name}</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>{fileSize(f.size)}</Typography>
                  <IconButton size="small" onClick={() => setFiles(files.filter((_, j) => j !== i))}><CloseRoundedIcon fontSize="small" /></IconButton>
                </Stack>
              ))}
            </Stack>
          )}
          {files.length > 0 && (
            <TextField size="small" fullWidth multiline placeholder="Note for your teacher (optional)" value={note}
              onChange={(e) => setNote(e.target.value)} sx={{ mb: 1.5 }} slotProps={{ htmlInput: { maxLength: 2000 } }} />
          )}
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", gap: 1 }}>
            <Button variant="outlined" startIcon={<UploadFileRoundedIcon />} disabled={files.length >= MAX_FILES || saving} onClick={() => input.current?.click()}>
              {files.length ? "Add more files" : s ? "Upload a new version" : "Choose files"}
            </Button>
            {files.length > 0 && (
              <Button variant="contained" disabled={saving} onClick={submit}>
                {saving ? <CircularProgress size={20} color="inherit" /> : s ? "Replace submission" : "Submit for my team"}
              </Button>
            )}
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Up to {MAX_FILES} files · PDF, Word, PowerPoint, Excel, ZIP
              {s && " · replacing removes the previous version"}
              {!s && pastDue && " · this will be marked late"}
            </Typography>
          </Stack>
        </Box>
      ) : (
        row.blocked_reason && row.state !== "graded" && (
          <Alert severity={!row.blocked_reason.startsWith("Only") && (row.blocked_reason.includes("topic") || row.blocked_reason.includes("team")) ? "warning" : "info"} icon={<LockRoundedIcon />}>
            {row.blocked_reason}
          </Alert>
        )
      )}
    </Paper>
  );
}

// ---------------------------------------------------------------- teacher
function TeacherMatrix({ data, onOpen }) {
  if (!data.teams.length)
    return <Alert severity="info">No teams yet — submissions appear here once teams exist.</Alert>;
  return (
    <Paper variant="outlined" sx={{ overflow: "hidden" }}>
      <TableContainer sx={{ maxHeight: "70vh" }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 600, minWidth: 200 }}>Team</TableCell>
              {data.milestones.map((m) => (
                <TableCell key={m.id} align="center" sx={{ minWidth: 140 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{m.title}</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {new Date(m.due_date).toLocaleDateString()} · {fmt(m.max_points)} pts
                  </Typography>
                </TableCell>
              ))}
              <TableCell align="center" sx={{ fontWeight: 600, minWidth: 100, borderLeft: 1, borderColor: "divider" }}>
                Total
                <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>/ {fmt(data.total_max_points)}</Typography>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {data.teams.map((t) => (
              <TableRow key={t.team_id} hover>
                <TableCell>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{t.team_name}</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>{t.members.join(", ")}</Typography>
                  {t.topic_title && <Chip size="small" variant="outlined" label={t.topic_title} sx={{ mt: 0.5, height: 20, fontSize: 11 }} />}
                </TableCell>
                {data.milestones.map((m) => {
                  const s = t.cells[m.id];
                  const past = new Date(m.due_date).getTime() < Date.now();
                  if (!s) return (
                    <TableCell key={m.id} align="center">
                      <Tooltip title="Grade without a submission (e.g. 0 for missing work)">
                        <Chip size="small" clickable variant="outlined" color={past ? "error" : "default"}
                          label={past ? "Missing" : "—"} onClick={() => onOpen(t, m, null)} />
                      </Tooltip>
                    </TableCell>
                  );
                  const state = s.grade != null ? "graded" : s.is_late ? "late" : "submitted";
                  return (
                    <TableCell key={m.id} align="center">
                      <Chip size="small" clickable color={STATE_META[state].color}
                        label={s.grade != null ? `${fmt(s.grade)} / ${fmt(m.max_points)}` : STATE_META[state].label}
                        onClick={() => onOpen(t, m, s)} />
                    </TableCell>
                  );
                })}
                <TableCell align="center" sx={{ borderLeft: 1, borderColor: "divider" }}>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{t.graded_count ? fmt(t.earned_points) : "—"}</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>{t.graded_count}/{data.milestones.length} graded</Typography>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
}

// ---------------------------------------------------------------- tab
export default function SubmissionsTab({ project }) {
  const [mine, setMine] = useState(null);
  const [all, setAll] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [snack, setSnack] = useState(null);
  const [open, setOpen] = useState(null); // { team, milestone, submission }

  const load = useCallback(async () => {
    try {
      if (project.can_manage) setAll(await getAllSubmissions(project.id));
      else setMine(await getMySubmissions(project.id));
      setError(null);
    } catch (err) {
      setError(apiError(err, "Could not load submissions."));
    } finally {
      setLoading(false);
    }
  }, [project.id, project.can_manage]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <PageSkeleton variant="list" />;
  if (error) return <Alert severity="error">{error}</Alert>;

  return (
    <Stack spacing={2.5}>
      {project.can_manage ? (
        <TeacherMatrix data={all} onOpen={(team, milestone, submission) => setOpen({ team, milestone, submission })} />
      ) : (
        <>
          {mine.graded_max_points > 0 && (
            <Alert severity="success" variant="outlined">
              Your team has <strong>{fmt(mine.earned_points)}</strong> of <strong>{fmt(mine.graded_max_points)}</strong> points on the
              milestones graded so far ({fmt(mine.total_max_points)} points in total).
            </Alert>
          )}
          {mine.team_name && (
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Submitting as <strong>{mine.team_name}</strong>{mine.topic_title && <> · topic: <strong>{mine.topic_title}</strong></>} —{" "}
              {mine.is_submitter
                ? <>you're responsible for uploading your team's work; the latest version counts.</>
                : <><strong>{mine.submitter_name || "your team leader"}</strong> uploads your team's work. You can see everything here.</>}
            </Typography>
          )}
          {mine.milestones.map((row) => (
            <MilestoneCard key={row.milestone.id} row={row} projectId={project.id} onDone={setMine} setSnack={setSnack} />
          ))}
        </>
      )}

      {/* teacher: view + grade one submission */}
      <GradeDialog
        open={open}
        onClose={() => setOpen(null)}
        onSave={async (grade, feedback, rubricScores) => {
          setAll(await gradeMilestone(project.id, open.team.team_id, open.milestone.id, grade, feedback, rubricScores));
          setOpen(null);
          setSnack({ severity: "success", message: `Graded — ${open.team.team_name} has been notified.` });
        }}
      />

      <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
      </Snackbar>
    </Stack>
  );
}


function GradeDialog({ open, onClose, onSave }) {
  const [grade, setGrade] = useState("");
  const [feedback, setFeedback] = useState("");
  const [scores, setScores] = useState({}); // rubric: criterionId -> points
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) {
      setGrade(open.submission?.grade != null ? String(open.submission.grade) : "");
      setFeedback(open.submission?.feedback || "");
      setScores(open.submission?.rubric_scores || {});
      setError(null);
    }
  }, [open]);

  if (!open) return <Dialog open={false} />;
  const { team, milestone: m, submission: s } = open;
  const rubric = m.rubric?.length ? m.rubric : null;
  const rubricDone = rubric ? rubric.every((c) => scores[c.id] != null) : true;
  const n = rubric ? rubric.reduce((acc, c) => acc + (scores[c.id] ?? 0), 0) : Number(grade);
  const invalid = rubric ? !rubricDone : grade === "" || isNaN(n) || n < 0 || n > m.max_points;
  const real = s && !s.no_submission;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSave(n, feedback.trim() || null, rubric ? scores : null);
    } catch (err) {
      setError(apiError(err, "Could not save the grade."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={() => !saving && onClose()} maxWidth="sm" fullWidth>
      <DialogTitle>{team.team_name} · {m.title}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          {error && <Alert severity="error">{error}</Alert>}
          <Typography variant="caption" sx={{ color: "text.secondary" }}>{team.members.join(", ")}{team.topic_title && ` · ${team.topic_title}`}</Typography>
          {real ? (
            <Paper variant="outlined" sx={{ p: 2, bgcolor: "background.default" }}>
              <FileList submission={s} />
              {s.note && <Typography variant="body2" sx={{ mt: 1.5, whiteSpace: "pre-wrap" }}>“{s.note}”</Typography>}
              <Box sx={{ mt: 1 }}><SubmissionMeta s={s} /></Box>
            </Paper>
          ) : (
            <Alert severity="warning">This team hasn't submitted anything for this milestone. You can still record a grade (e.g. 0).</Alert>
          )}
          {rubric ? (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>Click a level for each criterion</Typography>
              <RubricTable rubric={rubric} scores={scores} onSelect={(cid, pts) => setScores((sc) => ({ ...sc, [cid]: pts }))} />
              {!real && (
                <Button size="small" sx={{ mt: 1 }} onClick={() => setScores(Object.fromEntries(rubric.map((c) => [c.id, 0])))}>Give 0 on every criterion</Button>
              )}
            </Box>
          ) : (
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
              <TextField label="Grade" type="number" value={grade} onChange={(e) => setGrade(e.target.value)} error={grade !== "" && invalid}
                autoFocus sx={{ width: 140 }} slotProps={{ htmlInput: { min: 0, max: m.max_points, step: 0.5 } }} />
              <Typography sx={{ color: "text.secondary" }}>/ {fmt(m.max_points)}</Typography>
              {!real && <Button size="small" onClick={() => setGrade("0")}>Give 0</Button>}
            </Stack>
          )}
          <TextField label="Feedback for the team (optional)" multiline minRows={4} value={feedback} onChange={(e) => setFeedback(e.target.value)}
            placeholder="What was good? What should they improve?" slotProps={{ htmlInput: { maxLength: 2000 } }} />
          {s?.grade != null && (
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Currently {fmt(s.grade)} / {fmt(m.max_points)} — saving replaces it and notifies the team.
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" disabled={invalid || saving} onClick={save}>
          {saving ? <CircularProgress size={20} color="inherit" /> : `${s?.grade != null ? "Update grade" : "Save grade"}${rubric && rubricDone ? ` (${fmt(n)})` : ""}`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
