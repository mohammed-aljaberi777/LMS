/**
 * ReviewPublishTab — final check before results become official.
 *
 *  - Readiness checklist (missing marks, ungraded submissions, open assignments)
 *    with quick fixes: jump to Grade Entry, or mark a student Incomplete (I).
 *  - Results preview: average, pass/fail, letter distribution, every student.
 *  - "Publish Final Grades" → confirmation → official, visible, LOCKED.
 *
 * Props: courseId, active, version, entryDirty, onChanged(), onGoToEntry()
 */

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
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
import { alpha } from "@mui/material/styles";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import CancelRoundedIcon from "@mui/icons-material/CancelRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import PublishRoundedIcon from "@mui/icons-material/PublishRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import FactCheckRoundedIcon from "@mui/icons-material/FactCheckRounded";
import LeaderboardRoundedIcon from "@mui/icons-material/LeaderboardRounded";

import { apiError, getReview, publishFinalGrades, setIncomplete } from "../../api/gradebooks";
import { PageSkeleton, Section } from "../ui";

const fmt = (n) => (n == null ? "—" : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

function Stat({ label, value, color }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, flex: 1, minWidth: 130 }}>
      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        {label}
      </Typography>
      <Typography variant="h5" sx={{ fontWeight: 700, color: color ? `${color}.main` : "text.primary" }}>
        {value}
      </Typography>
    </Paper>
  );
}

function CheckItem({ ok, title, detail, children }) {
  const [open, setOpen] = useState(false);
  const expandable = !ok && Boolean(children);
  return (
    <Box sx={{ borderBottom: 1, borderColor: "divider", "&:last-child": { borderBottom: 0 } }}>
      <Stack
        direction="row"
        spacing={1.5}
        onClick={() => expandable && setOpen((o) => !o)}
        sx={{ alignItems: "center", px: 2.5, py: 1.75, cursor: expandable ? "pointer" : "default" }}
      >
        {ok ? <CheckCircleRoundedIcon color="success" /> : <CancelRoundedIcon color="error" />}
        <Box sx={{ flexGrow: 1 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {title}
          </Typography>
          {detail && (
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {detail}
            </Typography>
          )}
        </Box>
        {expandable && (
          <ExpandMoreRoundedIcon sx={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .2s" }} />
        )}
      </Stack>
      {expandable && (
        <Collapse in={open}>
          <Box sx={{ px: 2.5, pb: 2, pl: 7 }}>{children}</Box>
        </Collapse>
      )}
    </Box>
  );
}

export default function ReviewPublishTab({ courseId, active, version, entryDirty, onChanged, onGoToEntry }) {
  const [review, setReview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [incTarget, setIncTarget] = useState(null); // { student_id, name }
  const [incReason, setIncReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [snack, setSnack] = useState(null);

  const load = useCallback(async () => {
    try {
      setReview(await getReview(courseId));
      setError(null);
    } catch (err) {
      setError(err.response?.status === 400 ? "not_configured" : apiError(err, "Could not load the review."));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  // Refresh every time the tab is opened (marks may have changed in Grade Entry).
  useEffect(() => {
    if (active) load();
  }, [active, version, load]);

  async function toggleIncomplete(student, makeIncomplete, reason = null) {
    setBusy(true);
    try {
      await setIncomplete(courseId, student.student_id, makeIncomplete, reason);
      setIncTarget(null);
      setIncReason("");
      onChanged();
      await load();
      setSnack({ severity: "success", message: makeIncomplete ? `${student.name} marked Incomplete (I).` : `Incomplete removed for ${student.name}.` });
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Action failed.") });
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish() {
    setBusy(true);
    try {
      setReview(await publishFinalGrades(courseId));
      setPublishOpen(false);
      onChanged(true);
      setSnack({ severity: "success", message: "Final grades published. Students can now see their results." });
    } catch (err) {
      const d = err.response?.data?.detail;
      setSnack({
        severity: "error",
        message: d?.code === "not_ready" ? d.blockers[0] : apiError(err, "Could not publish."),
      });
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <PageSkeleton variant="list" />;
  if (error === "not_configured")
    return <Alert severity="info">Set up the grading configuration and enter marks first.</Alert>;
  if (error) return <Alert severity="error">{error}</Alert>;

  const published = review.status === "published";
  const byKind = (k) => review.issues.filter((i) => i.kind === k);
  const missing = byKind("missing");
  const ungraded = byKind("ungraded");
  const pending = byKind("pending");
  const incompleteRows = review.rows.filter((r) => r.incomplete);
  const passRate = review.complete_count ? Math.round((review.pass_count / review.complete_count) * 100) : null;
  const letters = Object.entries(review.distribution).sort((a, b) => b[1] - a[1]);

  const IssueList = ({ items, showIncomplete }) => (
    <Stack spacing={0.75}>
      {items.map((i) => (
        <Stack key={i.student_id + i.kind} direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", gap: 0.5 }}>
          <Typography variant="body2" sx={{ fontWeight: 500, minWidth: 140 }}>
            {i.name}
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary", flexGrow: 1 }}>
            {i.items.join(", ")}
          </Typography>
          {showIncomplete && !published && (
            <Button size="small" disabled={entryDirty} onClick={() => setIncTarget(i)}>
              Mark Incomplete
            </Button>
          )}
        </Stack>
      ))}
    </Stack>
  );

  return (
    <>
      {published ? (
        <Alert severity="success" icon={<LockRoundedIcon />}>
          <strong>Final grades published</strong> on {new Date(review.published_at).toLocaleString()}
          {review.published_by_name && ` by ${review.published_by_name}`}. Results are official, visible to students,
          and locked. Corrections can only be made by the admin, with a recorded reason.
        </Alert>
      ) : (
        entryDirty && (
          <Alert severity="warning" action={<Button color="inherit" onClick={onGoToEntry}>Go to Grade Entry</Button>}>
            You have unsaved marks in Grade Entry. Save them first — this review only uses saved marks.
          </Alert>
        )
      )}

      {/* ---------- numbers ---------- */}
      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.5 }}>
        <Stat label="Students" value={review.students_total} />
        <Stat label="Results ready" value={`${review.complete_count}/${review.students_total - review.incomplete_count}`} />
        <Stat label="Class average" value={review.average == null ? "—" : `${fmt(review.average)}%`} />
        <Stat label="Pass rate" value={passRate == null ? "—" : `${passRate}%`} color={passRate == null ? null : passRate >= 50 ? "success" : "error"} />
        <Stat label="Incomplete (I)" value={review.incomplete_count} color={review.incomplete_count ? "warning" : null} />
      </Stack>

      {/* ---------- checklist ---------- */}
      {!published && (
        <Section title="Ready to publish?" icon={<FactCheckRoundedIcon color="primary" />} flush>
          <CheckItem
            ok={review.students_total > 0}
            title={review.students_total > 0 ? "Students are enrolled" : "No students enrolled"}
          />
          <CheckItem
            ok={missing.length === 0}
            title={missing.length ? `${missing.length} student(s) are missing marks` : "Every mark is entered"}
            detail={missing.length ? "Enter the marks, type EX if excused, or mark the student Incomplete." : null}
          >
            <IssueList items={missing} showIncomplete />
            <Button size="small" variant="outlined" sx={{ mt: 1.5 }} onClick={onGoToEntry}>
              Open Grade Entry
            </Button>
          </CheckItem>
          <CheckItem
            ok={ungraded.length === 0}
            title={ungraded.length ? `${ungraded.length} student(s) have ungraded submissions` : "All assignment submissions are graded"}
            detail={ungraded.length ? "Grade them from the Assignments page, or override the mark in Grade Entry." : null}
          >
            <IssueList items={ungraded} showIncomplete />
          </CheckItem>
          <CheckItem
            ok={pending.length === 0}
            title={pending.length ? `${pending.length} student(s) have linked assignments not due yet` : "No linked assignment is still open"}
            detail={pending.length ? "Wait for the due date, or override the mark in Grade Entry." : null}
          >
            <IssueList items={pending} showIncomplete />
          </CheckItem>
        </Section>
      )}

      {/* ---------- incomplete students ---------- */}
      {incompleteRows.length > 0 && (
        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Incomplete (I) — results will be finalised later by the admin
          </Typography>
          <Stack spacing={0.75}>
            {incompleteRows.map((r) => (
              <Stack key={r.student_id} direction="row" spacing={1} sx={{ alignItems: "center" }}>
                <Chip size="small" label="I" color="warning" sx={{ fontWeight: 700 }} />
                <Typography variant="body2" sx={{ flexGrow: 1 }}>
                  {r.name}
                </Typography>
                {!published && (
                  <Button size="small" disabled={busy || entryDirty} onClick={() => toggleIncomplete(r, false)}>
                    Remove Incomplete
                  </Button>
                )}
              </Stack>
            ))}
          </Stack>
        </Paper>
      )}

      {/* ---------- results preview ---------- */}
      <Section
        title={published ? "Official results" : "Results preview"}
        icon={<LeaderboardRoundedIcon color="primary" />}
        flush
        action={
          letters.length > 0 && (
            <Stack direction="row" sx={{ gap: 0.5, flexWrap: "wrap", display: { xs: "none", sm: "flex" } }}>
              {letters.map(([l, n]) => (
                <Chip key={l} size="small" variant="outlined" label={`${l} × ${n}`} />
              ))}
            </Stack>
          )
        }
      >
        <TableContainer sx={{ maxHeight: 420 }}>
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 600 }}>Student</TableCell>
                <TableCell align="center" sx={{ fontWeight: 600 }}>Final</TableCell>
                <TableCell align="center" sx={{ fontWeight: 600 }}>Letter</TableCell>
                <TableCell align="center" sx={{ fontWeight: 600 }}>Result</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {review.rows.map((r) => (
                <TableRow key={r.student_id} hover>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>{r.name}</Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>{r.email}</Typography>
                  </TableCell>
                  <TableCell align="center">{r.final_percent == null ? "—" : `${fmt(r.final_percent)}%`}</TableCell>
                  <TableCell align="center">
                    {r.letter ? (
                      <Chip size="small" label={r.letter} sx={{ fontWeight: 700, minWidth: 40 }}
                        color={r.incomplete ? "warning" : r.passed === false ? "error" : "primary"}
                        variant={r.passed === false || r.incomplete ? "filled" : "outlined"} />
                    ) : "—"}
                  </TableCell>
                  <TableCell align="center">
                    {r.incomplete ? (
                      <Typography variant="caption" sx={{ color: "warning.main" }}>Incomplete</Typography>
                    ) : r.passed == null ? (
                      <Typography variant="caption" sx={{ color: "text.disabled" }}>Not ready</Typography>
                    ) : (
                      <Typography variant="caption" sx={{ fontWeight: 600, color: r.passed ? "success.main" : "error.main" }}>
                        {r.passed ? "Pass" : "Fail"}
                      </Typography>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        <Typography variant="caption" sx={{ display: "block", px: 3, py: 1.25, color: "text.secondary" }}>
          Pass mark {fmt(review.pass_mark)}%
        </Typography>
      </Section>

      {/* ---------- publish ---------- */}
      {!published && (
        <Paper
          variant="outlined"
          sx={(t) => ({
            p: 3,
            borderColor: review.ready ? "primary.main" : "divider",
            bgcolor: review.ready ? alpha(t.palette.primary.main, 0.04) : "transparent",
          })}
        >
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}>
            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                Publish Final Grades
              </Typography>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                {review.ready
                  ? "Everything is ready. Publishing makes results official and locks them."
                  : review.blockers[0] || "Fix the items above to enable publishing."}
              </Typography>
            </Box>
            <Button
              size="large"
              variant="contained"
              startIcon={<PublishRoundedIcon />}
              disabled={!review.ready || entryDirty || busy}
              onClick={() => {
                setUnderstood(false);
                setPublishOpen(true);
              }}
            >
              Publish Final Grades
            </Button>
          </Stack>
        </Paper>
      )}

      {/* ---------- incomplete dialog ---------- */}
      <Dialog open={Boolean(incTarget)} onClose={() => !busy && setIncTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Mark {incTarget?.name} Incomplete?</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ mb: 2 }}>
            The student gets <strong>I</strong> instead of a letter. Their final result is completed later by the admin
            (e.g. after a make-up exam).
          </Typography>
          <TextField
            autoFocus
            fullWidth
            label="Reason"
            placeholder="e.g. Medical leave — make-up exam next term"
            value={incReason}
            onChange={(e) => setIncReason(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 300 } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIncTarget(null)} disabled={busy}>Cancel</Button>
          <Button
            variant="contained"
            color="warning"
            disabled={busy || incReason.trim().length < 3}
            onClick={() => toggleIncomplete(incTarget, true, incReason.trim())}
          >
            {busy ? <CircularProgress size={20} color="inherit" /> : "Mark Incomplete"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ---------- publish confirmation ---------- */}
      <Dialog open={publishOpen} onClose={() => !busy && setPublishOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <WarningAmberRoundedIcon color="warning" />
            <span>Publish final grades?</span>
          </Stack>
        </DialogTitle>
        <DialogContent dividers>
          <Stack component="ul" spacing={1} sx={{ pl: 2.5, m: 0, mb: 2 }}>
            <Typography component="li" variant="body2">
              Results for <strong>{review.students_total} students</strong> become <strong>official</strong>.
            </Typography>
            <Typography component="li" variant="body2">
              Students will see their final percentage and letter grade.
            </Typography>
            <Typography component="li" variant="body2">
              All marks and the grading setup will be <strong>locked</strong> — you won't be able to edit them.
            </Typography>
            <Typography component="li" variant="body2">
              Any later correction must be made by the admin, and the reason is recorded.
            </Typography>
          </Stack>
          <FormControlLabel
            control={<Checkbox checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />}
            label="I have reviewed the results and understand they will be locked."
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPublishOpen(false)} disabled={busy}>Cancel</Button>
          <Button variant="contained" disabled={!understood || busy} onClick={handlePublish} startIcon={busy ? null : <LockRoundedIcon />}>
            {busy ? <CircularProgress size={20} color="inherit" /> : "Publish & lock"}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={Boolean(snack)} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
      </Snackbar>
    </>
  );
}
