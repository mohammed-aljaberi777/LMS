/**
 * AssignmentDetailPage — single assignment view.
 *
 * Sections:
 *   1. Header (back)
 *   2. Assignment info (title, instructions, due, points, resubmission policy, attachment)
 *   3. For students:
 *        - Grade card (if graded): big score + instructor feedback
 *        - Submission status (submitted yet? late?)
 *        - Submit / Re-submit (re-submit only if the instructor allows it)
 *   4. For instructor (owner):
 *        - Grading progress (graded X of Y)
 *        - List of submissions with student names, grade chips, Grade + Download buttons
 *        - Delete-assignment button
 */

import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  LinearProgress,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText,
  Paper,
  Snackbar,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import AttachFileRoundedIcon from "@mui/icons-material/AttachFileRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import GradingRoundedIcon from "@mui/icons-material/GradingRounded";
import HourglassTopRoundedIcon from "@mui/icons-material/HourglassTopRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import ReplayRoundedIcon from "@mui/icons-material/ReplayRounded";

import { useAuth } from "../auth/AuthContext";
import {
  deleteAssignment,
  downloadAssignmentAttachment,
  getAssignment,
} from "../api/assignments";
import { getCourse } from "../api/courses";
import {
  downloadSubmission,
  getMySubmission,
  gradeSubmission,
  listAssignmentSubmissions,
  submitAssignment,
} from "../api/submissions";
import SubmitAssignmentDialog from "../components/SubmitAssignmentDialog";
import GradeSubmissionDialog from "../components/GradeSubmissionDialog";
import { BackLink, PageSkeleton } from "../components/ui";

function daysUntil(dueDate) {
  const diff = new Date(dueDate).getTime() - Date.now();
  const days = Math.ceil(diff / 86_400_000);
  if (days < 0) return { text: `${-days}d overdue`, color: "error" };
  if (days === 0) return { text: "Due today", color: "warning" };
  if (days === 1) return { text: "Due tomorrow", color: "warning" };
  if (days <= 7) return { text: `Due in ${days}d`, color: "warning" };
  return { text: `Due in ${days}d`, color: "default" };
}

function initials(name = "") {
  return name
    .split(" ")
    .filter(Boolean)
    .map((s) => s[0].toUpperCase())
    .slice(0, 2)
    .join("");
}

// 85 -> "85", 87.5 -> "87.5"
function fmt(n) {
  return Number.isInteger(n) ? String(n) : String(Number(n).toFixed(1));
}

// Pick a color for a score as a % of max.
function scoreColor(grade, max) {
  const pct = (grade / max) * 100;
  if (pct >= 85) return "success";
  if (pct >= 60) return "warning";
  return "error";
}

export default function AssignmentDetailPage() {
  const { assignmentId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [assignment, setAssignment] = useState(null);
  const [course, setCourse] = useState(null);
  const [mySubmission, setMySubmission] = useState(null);
  const [allSubmissions, setAllSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [gradeTarget, setGradeTarget] = useState(null);
  const [snack, setSnack] = useState(null);

  const isInstructor =
    assignment && (assignment.instructor_id === user?.id || user?.role === "admin");
  const isStudent = !!assignment && !isInstructor;
  const maxPoints = assignment?.max_points ?? 100;
  const allowResubmission = assignment?.allow_resubmission ?? true;

  useEffect(() => {
    async function load() {
      try {
        const a = await getAssignment(assignmentId);
        setAssignment(a);

        getCourse(a.course_id).then(setCourse).catch(() => {});

        const isOwner = a.instructor_id === user?.id || user?.role === "admin";
        if (isOwner) {
          const all = await listAssignmentSubmissions(a.id);
          setAllSubmissions(all);
        } else {
          const mine = await getMySubmission(a.id).catch(() => null);
          setMySubmission(mine);
        }
      } catch (err) {
        setError(err.response?.data?.detail || "Could not load assignment.");
      } finally {
        setLoading(false);
      }
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignmentId]);

  const gradedCount = useMemo(
    () => allSubmissions.filter((s) => s.grade != null).length,
    [allSubmissions],
  );
  const averageGrade = useMemo(() => {
    const graded = allSubmissions.filter((s) => s.grade != null);
    if (graded.length === 0) return null;
    return graded.reduce((sum, s) => sum + s.grade, 0) / graded.length;
  }, [allSubmissions]);

  async function handleSubmit(file) {
    const result = await submitAssignment(assignment.id, file);
    setMySubmission(result);
    setSnack({ severity: "success", message: "Submission uploaded." });
  }

  async function handleSaveGrade({ grade, feedback }) {
    const updated = await gradeSubmission(gradeTarget.id, { grade, feedback });
    setAllSubmissions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    setSnack({
      severity: "success",
      message: `Graded ${updated.student_name || "student"}: ${fmt(updated.grade)}/${maxPoints}`,
    });
  }

  async function handleDownloadAttachment() {
    try {
      await downloadAssignmentAttachment(
        assignment.id,
        assignment.original_filename || assignment.title || "file",
      );
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Download failed.",
      });
    }
  }

  async function handleDownloadSubmission(s) {
    try {
      await downloadSubmission(s.id, s.original_filename || "submission");
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Download failed.",
      });
    }
  }

  async function handleDeleteAssignment() {
    if (
      !window.confirm(
        `Move "${assignment.title}" to Deleted items? Students won't see it any more, but nothing is lost — you can restore it (with every submission) from Deleted items.`,
      )
    )
      return;
    try {
      await deleteAssignment(assignment.id);
      navigate("/assignments");
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Delete failed.",
      });
    }
  }

  if (loading) {
    return (
      <PageSkeleton variant="detail" />
    );
  }

  if (error) {
    return (
      <Box>
        <BackLink onClick={() => navigate(-1)}>Back</BackLink>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  }

  const due = daysUntil(assignment.due_date);

  return (
    <Box>
      <BackLink onClick={() => navigate(-1)}>Back</BackLink>

      {/* ---------- Assignment info ---------- */}
      <Paper sx={{ p: { xs: 2.5, sm: 4 } }}>
        {course && (
          <Typography
            variant="body2"
            sx={{ color: "text.secondary", cursor: "pointer", mb: 1, "&:hover": { color: "primary.main" } }}
            onClick={() => navigate(`/courses/${course.id}`)}
          >
            ← {course.title}
          </Typography>
        )}

        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={2}
          sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between", mb: 2 }}
        >
          <Typography variant="h4">{assignment.title}</Typography>
          <Chip label={due.text} color={due.color === "default" ? undefined : due.color} />
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", mb: 2 }} useFlexGap>
          <Typography variant="body2" sx={{ color: "text.secondary", mr: 1 }}>
            Due: {new Date(assignment.due_date).toLocaleString()}
          </Typography>
          <Chip size="small" variant="outlined" label={`${maxPoints} points`} />
          <Chip
            size="small"
            variant="outlined"
            icon={allowResubmission ? <ReplayRoundedIcon /> : <LockRoundedIcon />}
            label={allowResubmission ? "Resubmission allowed" : "One attempt only"}
          />
        </Stack>

        {assignment.instructions && (
          <Typography sx={{ color: "text.secondary", whiteSpace: "pre-wrap", mt: 2 }}>
            {assignment.instructions}
          </Typography>
        )}

        {assignment.file_path && (
          <Box sx={{ mt: 3 }}>
            <Button variant="outlined" startIcon={<AttachFileRoundedIcon />} onClick={handleDownloadAttachment}>
              {assignment.original_filename || "Download attachment"}
            </Button>
          </Box>
        )}

        {isInstructor && (
          <Box sx={{ mt: 3 }}>
            <Button
              variant="outlined"
              color="error"
              startIcon={<DeleteOutlineRoundedIcon />}
              onClick={handleDeleteAssignment}
            >
              Delete assignment
            </Button>
          </Box>
        )}
      </Paper>

      {/* ---------- Student: grade card ---------- */}
      {isStudent && mySubmission?.grade != null && (
        <Paper
          variant="outlined"
          sx={{
            p: 3,
            mt: 3,
            borderColor: `${scoreColor(mySubmission.grade, maxPoints)}.main`,
            borderWidth: 2,
          }}
        >
          <Stack sx={{ alignItems: { sm: "center" } }} direction={{ xs: "column", sm: "row" }} spacing={3}>
            <Box sx={{ textAlign: "center", minWidth: 140 }}>
              <Typography sx={{ color: "text.secondary" }} variant="overline">
                Your grade
              </Typography>
              <Typography sx={{ fontWeight: 700, color: `${scoreColor(mySubmission.grade, maxPoints)}.main` }}
                variant="h3"
              >
                {fmt(mySubmission.grade)}
                <Typography sx={{ color: "text.secondary" }} component="span" variant="h5">
                  {" "}/ {maxPoints}
                </Typography>
              </Typography>
              <Typography sx={{ color: "text.secondary" }} variant="caption">
                {Math.round((mySubmission.grade / maxPoints) * 100)}%
              </Typography>
            </Box>
            <Divider orientation="vertical" flexItem sx={{ display: { xs: "none", sm: "block" } }} />
            <Box sx={{ flexGrow: 1 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
                <GradingRoundedIcon color="primary" fontSize="small" />
                <Typography sx={{ fontWeight: 600 }} variant="subtitle1">
                  Instructor feedback
                </Typography>
              </Stack>
              <Typography sx={{ color: mySubmission.feedback ? "text.primary" : "text.secondary", whiteSpace: "pre-wrap" }}>
                {mySubmission.feedback || "No written feedback."}
              </Typography>
              {mySubmission.graded_at && (
                <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>
                  Graded {new Date(mySubmission.graded_at).toLocaleString()}
                </Typography>
              )}
            </Box>
          </Stack>
        </Paper>
      )}

      {/* ---------- Student: submission ---------- */}
      {isStudent && (
        <Paper sx={{ p: { xs: 2.5, sm: 4 }, mt: 3 }}>
          <Typography variant="h6" sx={{ mb: 2 }}>
            Your submission
          </Typography>
          <Divider sx={{ mb: 2 }} />

          {mySubmission ? (
            <Box>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", mb: 2 }} useFlexGap>
                <CheckCircleRoundedIcon color="success" />
                <Typography>
                  Submitted <strong>{new Date(mySubmission.submitted_at).toLocaleString()}</strong>
                </Typography>
                {mySubmission.is_late && (
                  <Chip icon={<WarningAmberRoundedIcon />} label="Late" color="warning" size="small" />
                )}
                {mySubmission.grade == null && (
                  <Chip icon={<HourglassTopRoundedIcon />} label="Awaiting grade" size="small" />
                )}
              </Stack>
              <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
                File: {mySubmission.original_filename}
              </Typography>
              <Stack sx={{ alignItems: "center", flexWrap: "wrap" }} direction="row" spacing={1} useFlexGap>
                <Button
                  variant="outlined"
                  startIcon={<DownloadRoundedIcon />}
                  onClick={() => handleDownloadSubmission(mySubmission)}
                >
                  Download my submission
                </Button>
                {allowResubmission ? (
                  <Button variant="contained" onClick={() => setSubmitOpen(true)}>
                    Re-submit
                  </Button>
                ) : (
                  <Chip icon={<LockRoundedIcon />} label="Resubmission not allowed" variant="outlined" />
                )}
              </Stack>
            </Box>
          ) : (
            <Box>
              <Typography sx={{ color: "text.secondary", mb: 2 }}>
                You haven't submitted this assignment yet.
                {!allowResubmission && " You have one attempt only — double-check your file before submitting."}
              </Typography>
              <Button variant="contained" size="large" onClick={() => setSubmitOpen(true)}>
                Submit your work
              </Button>
            </Box>
          )}
        </Paper>
      )}

      {/* ---------- Instructor: submissions + grading ---------- */}
      {isInstructor && (
        <Paper sx={{ p: { xs: 2.5, sm: 4 }, mt: 3 }}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1}
            sx={{ justifyContent: "space-between", alignItems: { sm: "center" }, mb: 2 }}
          >
            <Typography variant="h6">Submissions ({allSubmissions.length})</Typography>
            {allSubmissions.length > 0 && (
              <Stack direction="row" spacing={1}>
                <Chip size="small" color="primary" label={`Graded ${gradedCount}/${allSubmissions.length}`} />
                {averageGrade != null && (
                  <Chip size="small" variant="outlined" label={`Average ${fmt(averageGrade)}/${maxPoints}`} />
                )}
              </Stack>
            )}
          </Stack>

          {allSubmissions.length > 0 && (
            <LinearProgress
              variant="determinate"
              value={(gradedCount / allSubmissions.length) * 100}
              sx={{ mb: 2, height: 6, borderRadius: 3 }}
            />
          )}
          <Divider sx={{ mb: 1 }} />

          {allSubmissions.length === 0 ? (
            <Box sx={{ py: 3, textAlign: "center" }}>
              <Typography sx={{ color: "text.secondary" }}>No students have submitted yet.</Typography>
            </Box>
          ) : (
            <List disablePadding>
              {allSubmissions.map((s, idx) => (
                <Box key={s.id}>
                  <ListItem
                    sx={{ py: 1.5, pr: 22 }}
                    secondaryAction={
                      <Stack sx={{ alignItems: "center" }} direction="row" spacing={1}>
                        <Tooltip title="Download submission">
                          <IconButton onClick={() => handleDownloadSubmission(s)}>
                            <DownloadRoundedIcon />
                          </IconButton>
                        </Tooltip>
                        <Button
                          size="small"
                          variant={s.grade == null ? "contained" : "outlined"}
                          startIcon={<GradingRoundedIcon />}
                          onClick={() => setGradeTarget(s)}
                        >
                          {s.grade == null ? "Grade" : "Edit"}
                        </Button>
                      </Stack>
                    }
                  >
                    <ListItemAvatar>
                      <Avatar sx={{ bgcolor: "primary.main" }}>{initials(s.student_name || "?")}</Avatar>
                    </ListItemAvatar>
                    <ListItemText
                      primary={
                        <Stack sx={{ alignItems: "center", flexWrap: "wrap" }} direction="row" spacing={1} useFlexGap>
                          <Typography sx={{ fontWeight: 600 }}>{s.student_name || "Unknown student"}</Typography>
                          {s.grade != null ? (
                            <Chip
                              size="small"
                              color={scoreColor(s.grade, maxPoints)}
                              label={`${fmt(s.grade)}/${maxPoints}`}
                            />
                          ) : (
                            <Chip size="small" label="Pending" />
                          )}
                          {s.is_late && <Chip label="Late" size="small" color="warning" variant="outlined" />}
                        </Stack>
                      }
                      secondary={`${s.original_filename} · ${new Date(s.submitted_at).toLocaleString()}`}
                      slotProps={{ secondary: { noWrap: true } }}
                    />
                  </ListItem>
                  {idx < allSubmissions.length - 1 && <Divider />}
                </Box>
              ))}
            </List>
          )}
        </Paper>
      )}

      {/* ---------- Dialogs ---------- */}
      {isStudent && (
        <SubmitAssignmentDialog
          open={submitOpen}
          onClose={() => setSubmitOpen(false)}
          assignmentTitle={assignment.title}
          hasPrevious={Boolean(mySubmission)}
          onSubmit={handleSubmit}
        />
      )}

      {isInstructor && (
        <GradeSubmissionDialog
          open={Boolean(gradeTarget)}
          onClose={() => setGradeTarget(null)}
          submission={gradeTarget}
          maxPoints={maxPoints}
          onSave={handleSaveGrade}
        />
      )}

      <Snackbar
        open={Boolean(snack)}
        autoHideDuration={3500}
        onClose={() => setSnack(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        {snack ? (
          <Alert severity={snack.severity} onClose={() => setSnack(null)}>
            {snack.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Box>
  );
}
