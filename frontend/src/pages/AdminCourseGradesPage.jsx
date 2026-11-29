/**
 * AdminCourseGradesPage — URL: /admin/grade-corrections/:courseId (admin)
 *
 * Read-only view of a published gradebook + "Correct" per student.
 * The correction dialog previews old → new result live, and requires a reason.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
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
  Typography,
} from "@mui/material";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import EditNoteRoundedIcon from "@mui/icons-material/EditNoteRounded";

import { letterFor } from "../api/grading";
import { adminCorrectStudent, apiError, computeFinal, getGradebook, parseMark } from "../api/gradebooks";
import { BackLink, PageHeader, PageSkeleton } from "../components/ui";
import ChangeInfo from "../components/grades/ChangeInfo";

const fmt = (n) => (n == null ? "—" : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const cellText = (c) => (c?.excused ? "EX" : c?.value == null ? "" : fmt(c.value));

function ResultChip({ incomplete, letter, percent, passMark }) {
  if (incomplete) return <Chip size="small" label="I" color="warning" sx={{ fontWeight: 700, minWidth: 40 }} />;
  if (!letter) return <Typography variant="caption" sx={{ color: "text.disabled" }}>—</Typography>;
  const fail = percent != null && percent < passMark;
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", justifyContent: "center" }}>
      <Chip size="small" label={letter} color={fail ? "error" : "primary"} variant={fail ? "filled" : "outlined"} sx={{ fontWeight: 700, minWidth: 40 }} />
      <Typography variant="caption">{fmt(percent)}%</Typography>
    </Stack>
  );
}

function CorrectionDialog({ open, student, data, onClose, onSaved }) {
  const [values, setValues] = useState({});
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (student) {
      setValues(Object.fromEntries(data.components.map((c) => [c.id, cellText(student.cells[c.id])])));
      setReason("");
      setError(null);
    }
  }, [student, data]);

  const preview = useMemo(() => {
    if (!student) return null;
    const cells = {};
    let invalid = false;
    let changed = 0;
    for (const c of data.components) {
      const p = parseMark(values[c.id], c.max_score);
      if (p.error) invalid = true;
      cells[c.id] = p.error ? { value: null } : p;
      if ((values[c.id] ?? "") !== cellText(student.cells[c.id])) changed += 1;
    }
    const r = computeFinal(data.components, cells);
    return { invalid, changed, result: r, letter: letterFor(r.final_percent, data.scale) };
  }, [values, student, data]);

  if (!student) return null;
  const willStayIncomplete = !preview.result.complete && student.incomplete;
  const blocked = !preview.result.complete && !student.incomplete;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const cells = data.components
        .filter((c) => (values[c.id] ?? "") !== cellText(student.cells[c.id]))
        .map((c) => {
          const p = parseMark(values[c.id], c.max_score);
          return { component_id: c.id, value: p.value, excused: p.excused };
        });
      const fresh = await adminCorrectStudent(data.course_id, student.student_id, cells, reason.trim());
      onSaved(fresh, student.name);
    } catch (err) {
      setError(apiError(err, "Could not save the correction."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={() => !saving && onClose()} maxWidth="sm" fullWidth>
      <DialogTitle>
        {student.incomplete ? "Finalise" : "Correct"} {student.name}'s result
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          {error && <Alert severity="error">{error}</Alert>}
          {student.incomplete && (
            <Alert severity="warning">
              Marked Incomplete{student.incomplete_reason ? `: ${student.incomplete_reason}` : ""}. Enter the missing marks
              (or EX) to turn the I into a final result.
            </Alert>
          )}

          <Stack spacing={1.25}>
            {data.components.map((c) => {
              const p = parseMark(values[c.id], c.max_score);
              const edited = (values[c.id] ?? "") !== cellText(student.cells[c.id]);
              return (
                <Stack key={c.id} direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                  <Box sx={{ flexGrow: 1 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.name}</Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>
                      out of {fmt(c.max_score)} · {fmt(c.weight)}% · was {cellText(student.cells[c.id]) || "empty"}
                    </Typography>
                  </Box>
                  <TextField
                    size="small"
                    value={values[c.id] ?? ""}
                    onChange={(e) => setValues((v) => ({ ...v, [c.id]: e.target.value }))}
                    error={Boolean(p.error)}
                    helperText={p.error}
                    placeholder="—"
                    sx={{ width: 110, "& input": { textAlign: "center", fontWeight: edited ? 700 : 400 } }}
                    color={edited ? "warning" : "primary"}
                    focused={edited || undefined}
                  />
                </Stack>
              );
            })}
          </Stack>

          {/* old → new */}
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>Result</Typography>
            <Stack direction="row" spacing={2} sx={{ alignItems: "center", mt: 0.5 }}>
              <ResultChip incomplete={student.incomplete} letter={student.result.letter} percent={student.result.final_percent} passMark={data.pass_mark} />
              <ArrowForwardRoundedIcon sx={{ color: "text.disabled" }} />
              {preview.invalid ? (
                <Typography variant="caption" sx={{ color: "error.main" }}>Fix the invalid marks</Typography>
              ) : willStayIncomplete ? (
                <ResultChip incomplete />
              ) : blocked ? (
                <Typography variant="caption" sx={{ color: "error.main" }}>Every item needs a mark or EX</Typography>
              ) : (
                <ResultChip letter={preview.letter} percent={preview.result.final_percent} passMark={data.pass_mark} />
              )}
            </Stack>
          </Paper>

          <TextField
            label="Reason (required, recorded)"
            placeholder="e.g. Exam re-marked: page 4 was not counted"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            multiline
            minRows={2}
            fullWidth
            slotProps={{ htmlInput: { maxLength: 300 } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button
          variant="contained"
          disabled={saving || preview.invalid || blocked || preview.changed === 0 || reason.trim().length < 5}
          onClick={save}
        >
          {saving ? <CircularProgress size={20} color="inherit" /> : "Save correction"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function AdminCourseGradesPage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [target, setTarget] = useState(null);
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const [snack, setSnack] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await getGradebook(courseId));
    } catch (err) {
      setError(apiError(err, "Could not load this gradebook."));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <PageSkeleton variant="list" />;
  if (error)
    return (
      <Box>
        <BackLink onClick={() => navigate("/admin/grade-corrections")}>Grade corrections</BackLink>
        <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>
      </Box>
    );

  const published = data.status === "published";
  const rows = onlyIncomplete ? data.students.filter((s) => s.incomplete) : data.students;
  const incCount = data.students.filter((s) => s.incomplete).length;

  return (
    <Box>
      <BackLink onClick={() => navigate("/admin/grade-corrections")}>Grade corrections</BackLink>
      <PageHeader
        eyebrow="Admin · Published results"
        title={data.course_title}
        description={published ? `Published ${new Date(data.published_at).toLocaleDateString()} · ${data.students.length} students` : null}
        sx={{ mt: 2 }}
        actions={
          incCount > 0 && (
            <Chip
              label={`Incomplete only (${incCount})`}
              color={onlyIncomplete ? "warning" : "default"}
              variant={onlyIncomplete ? "filled" : "outlined"}
              onClick={() => setOnlyIncomplete((v) => !v)}
            />
          )
        }
      />

      {!published && (
        <Alert severity="info" sx={{ mb: 2 }}>
          These grades aren't published yet — the instructor can still edit them, so no admin correction is needed.
        </Alert>
      )}

      <Paper variant="outlined" sx={{ overflow: "hidden" }}>
        <TableContainer sx={{ maxHeight: "70vh" }}>
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 600, minWidth: 180 }}>Student</TableCell>
                {data.components.map((c) => (
                  <TableCell key={c.id} align="center" sx={{ minWidth: 90 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{c.name}</Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>/{fmt(c.max_score)} · {fmt(c.weight)}%</Typography>
                  </TableCell>
                ))}
                <TableCell align="center" sx={{ fontWeight: 600, minWidth: 110 }}>Result</TableCell>
                <TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s.student_id} hover>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>{s.name}</Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>{s.email}</Typography>
                  </TableCell>
                  {data.components.map((c) => (
                    <TableCell key={c.id} align="center">
                      {cellText(s.cells[c.id]) || <Typography component="span" variant="caption" sx={{ color: "text.disabled" }}>—</Typography>}
                      {s.cells[c.id]?.history?.length > 0 && (
                        <Box component="span" sx={{ ml: 0.5 }}>
                          <ChangeInfo history={s.cells[c.id].history} size={14} label={c.name} />
                        </Box>
                      )}
                    </TableCell>
                  ))}
                  <TableCell align="center">
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", justifyContent: "center" }}>
                      <ResultChip incomplete={s.incomplete} letter={s.result.letter} percent={s.result.final_percent} passMark={data.pass_mark} />
                      <ChangeInfo history={s.result_history} size={15} label="Result" />
                    </Stack>
                  </TableCell>
                  <TableCell align="right">
                    {published && (
                      <Button
                        size="small"
                        startIcon={<EditNoteRoundedIcon />}
                        color={s.incomplete ? "warning" : "primary"}
                        onClick={() => setTarget(s)}
                      >
                        {s.incomplete ? "Finalise" : "Correct"}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      <CorrectionDialog
        open={Boolean(target)}
        student={target}
        data={data}
        onClose={() => setTarget(null)}
        onSaved={(fresh, name) => {
          setData(fresh);
          setTarget(null);
          setSnack(`${name}'s result was updated and the change was recorded.`);
        }}
      />

      <Snackbar open={Boolean(snack)} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity="success" onClose={() => setSnack(null)}>{snack}</Alert> : undefined}
      </Snackbar>
    </Box>
  );
}
