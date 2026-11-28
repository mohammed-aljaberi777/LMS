/**
 * CourseQuizzesSection — the "Quizzes" block on the course detail page.
 *
 * Self-contained: loads its own data, owns its dialogs and snackbar.
 *
 * Props:
 *  - courseId
 *  - isOwner (bool)  — instructor who owns the course
 *  - canView (bool)  — owner / admin / enrolled student
 */

import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  Paper,
  Snackbar,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import QuizRoundedIcon from "@mui/icons-material/QuizRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import PublishRoundedIcon from "@mui/icons-material/PublishRounded";
import UnpublishedRoundedIcon from "@mui/icons-material/UnpublishedRounded";
import BarChartRoundedIcon from "@mui/icons-material/BarChartRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import TimerRoundedIcon from "@mui/icons-material/TimerRounded";

import {
  createQuiz,
  deleteQuiz,
  fmtPoints,
  getQuiz,
  listCourseQuizzes,
  scoreColor,
  updateQuiz,
} from "../api/quizzes";
import QuizBuilderDialog from "./QuizBuilderDialog";

export default function CourseQuizzesSection({ courseId, isOwner, canView }) {
  const navigate = useNavigate();
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editing, setEditing] = useState(null); // full quiz or null (= create)
  const [snack, setSnack] = useState(null);

  const load = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    try {
      setQuizzes(await listCourseQuizzes(courseId));
    } catch {
      setQuizzes([]);
    } finally {
      setLoading(false);
    }
  }, [courseId, canView]);

  useEffect(() => {
    load();
  }, [load]);

  const toast = (severity, message) => setSnack({ severity, message });
  const errMsg = (err, fallback) => {
    const d = err.response?.data?.detail;
    return typeof d === "string" ? d : fallback;
  };

  // ---------- instructor actions ----------
  function openCreate() {
    setEditing(null);
    setBuilderOpen(true);
  }

  async function openEdit(quiz) {
    try {
      setEditing(await getQuiz(quiz.id)); // full quiz incl. questions + answers
      setBuilderOpen(true);
    } catch (err) {
      toast("error", errMsg(err, "Could not load quiz."));
    }
  }

  async function handleSave(payload) {
    if (editing) {
      await updateQuiz(editing.id, payload);
      toast("success", "Quiz updated.");
    } else {
      await createQuiz(courseId, payload);
      toast("success", "Quiz saved as a draft.");
    }
    await load();
  }

  async function togglePublish(quiz) {
    try {
      await updateQuiz(quiz.id, { is_published: !quiz.is_published });
      toast(
        "success",
        quiz.is_published ? "Quiz unpublished." : "Quiz published — students have been notified.",
      );
      await load();
    } catch (err) {
      toast("error", errMsg(err, "Could not change publish state."));
    }
  }

  async function handleDelete(quiz) {
    if (!window.confirm(`Delete "${quiz.title}" and all student attempts? This cannot be undone.`)) return;
    try {
      await deleteQuiz(quiz.id);
      setQuizzes((prev) => prev.filter((q) => q.id !== quiz.id));
      toast("success", "Quiz deleted.");
    } catch (err) {
      toast("error", errMsg(err, "Delete failed."));
    }
  }

  // ---------- student actions ----------
  function handleStart(quiz) {
    if (!quiz.has_in_progress && quiz.time_limit_minutes) {
      const ok = window.confirm(
        `"${quiz.title}" has a ${quiz.time_limit_minutes}-minute time limit. The timer starts as soon as you begin. Start now?`,
      );
      if (!ok) return;
    }
    navigate(`/quizzes/${quiz.id}/take`);
  }

  return (
    <Paper sx={{ p: { xs: 2.5, sm: 4 }, mt: 3 }}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={2}
        sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between", mb: 2 }}
      >
        <Stack sx={{ alignItems: "center" }} direction="row" spacing={1}>
          <QuizRoundedIcon color="secondary" />
          <Typography variant="h5">Quizzes</Typography>
        </Stack>
        {isOwner && (
          <Button variant="outlined" startIcon={<AddRoundedIcon />} onClick={openCreate}>
            New quiz
          </Button>
        )}
      </Stack>
      <Divider sx={{ mb: 2 }} />

      {!canView ? (
        <Box sx={{ py: 3, textAlign: "center" }}>
          <Typography sx={{ color: "text.secondary" }}>Enrol in this course to take its quizzes.</Typography>
        </Box>
      ) : loading ? (
        <Box sx={{ py: 3, textAlign: "center" }}>
          <CircularProgress size={28} />
        </Box>
      ) : quizzes.length === 0 ? (
        <Box sx={{ py: 3, textAlign: "center" }}>
          <QuizRoundedIcon sx={{ fontSize: 40, color: "text.disabled" }} />
          <Typography sx={{ color: "text.secondary", mt: 1 }}>
            {isOwner ? "No quizzes yet. Click “New quiz” to build one." : "No quizzes published yet."}
          </Typography>
        </Box>
      ) : (
        <Stack spacing={1.5}>
          {quizzes.map((q) => {
            const attemptsLeft = (q.max_attempts ?? 1) - (q.attempts_used ?? 0);
            return (
              <Paper key={q.id} variant="outlined" sx={{ p: 2 }}>
                <Stack sx={{ alignItems: { md: "center" }, justifyContent: "space-between" }}
                  direction={{ xs: "column", md: "row" }}
                  spacing={2}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap", mb: 0.5 }}>
                      <Typography sx={{ fontWeight: 600 }} variant="subtitle1">
                        {q.title}
                      </Typography>
                      {isOwner && (
                        <Chip
                          size="small"
                          color={q.is_published ? "success" : "default"}
                          label={q.is_published ? "Published" : "Draft"}
                        />
                      )}
                      {!isOwner && q.best_score != null && (
                        <Chip
                          size="small"
                          color={scoreColor(q.best_score, q.total_points)}
                          label={`Best: ${fmtPoints(q.best_score)}/${fmtPoints(q.total_points)}`}
                        />
                      )}
                    </Stack>
                    <Stack sx={{ flexWrap: "wrap" }} direction="row" spacing={1} useFlexGap>
                      <Chip size="small" variant="outlined" label={`${q.question_count} questions`} />
                      <Chip size="small" variant="outlined" label={`${fmtPoints(q.total_points)} pts`} />
                      <Chip
                        size="small"
                        variant="outlined"
                        icon={<TimerRoundedIcon />}
                        label={q.time_limit_minutes ? `${q.time_limit_minutes} min` : "No time limit"}
                      />
                      <Chip
                        size="small"
                        variant="outlined"
                        label={
                          isOwner
                            ? `${q.max_attempts} attempt${q.max_attempts === 1 ? "" : "s"} · ${q.attempt_count ?? 0} submitted`
                            : `Attempts: ${q.attempts_used ?? 0}/${q.max_attempts}`
                        }
                      />
                    </Stack>
                  </Box>

                  {/* ---------- actions ---------- */}
                  {isOwner ? (
                    <Stack sx={{ alignItems: "center", flexShrink: 0 }} direction="row" spacing={0.5}>
                      <Button
                        size="small"
                        variant={q.is_published ? "outlined" : "contained"}
                        color={q.is_published ? "inherit" : "success"}
                        startIcon={q.is_published ? <UnpublishedRoundedIcon /> : <PublishRoundedIcon />}
                        onClick={() => togglePublish(q)}
                      >
                        {q.is_published ? "Unpublish" : "Publish"}
                      </Button>
                      <Tooltip title="Results">
                        <IconButton onClick={() => navigate(`/quizzes/${q.id}/results`)}>
                          <BarChartRoundedIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Edit">
                        <IconButton onClick={() => openEdit(q)}>
                          <EditRoundedIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete">
                        <IconButton color="error" onClick={() => handleDelete(q)}>
                          <DeleteOutlineRoundedIcon />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  ) : (
                    <Stack sx={{ alignItems: "center", flexShrink: 0 }} direction="row" spacing={1}>
                      {(q.attempts_used ?? 0) > 0 && (
                        <Button size="small" onClick={() => navigate(`/quizzes/${q.id}/results`)}>
                          My results
                        </Button>
                      )}
                      {q.has_in_progress ? (
                        <Button variant="contained" color="warning" startIcon={<PlayArrowRoundedIcon />} onClick={() => handleStart(q)}>
                          Resume
                        </Button>
                      ) : attemptsLeft > 0 ? (
                        <Button variant="contained" startIcon={<PlayArrowRoundedIcon />} onClick={() => handleStart(q)}>
                          {(q.attempts_used ?? 0) > 0 ? "Retake" : "Start"}
                        </Button>
                      ) : (
                        <Chip label="No attempts left" variant="outlined" />
                      )}
                    </Stack>
                  )}
                </Stack>
              </Paper>
            );
          })}
        </Stack>
      )}

      {isOwner && (
        <QuizBuilderDialog
          open={builderOpen}
          onClose={() => setBuilderOpen(false)}
          initialQuiz={editing}
          onSave={handleSave}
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
    </Paper>
  );
}
