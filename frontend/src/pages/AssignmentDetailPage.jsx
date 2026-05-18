/**
 * AssignmentDetailPage — single assignment view.
 *
 * Sections:
 *   1. Header (back)
 *   2. Assignment info (title, instructions, due, attached file)
 *   3. For students:
 *        - Your submission status (submitted yet? late?)
 *        - Submit / Re-submit button
 *   4. For instructor (owner):
 *        - List of all submissions, with download for each
 *        - Delete-assignment button
 */

import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Paper,
  Snackbar,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import AttachFileRoundedIcon from "@mui/icons-material/AttachFileRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import PersonRoundedIcon from "@mui/icons-material/PersonRounded";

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
  listAssignmentSubmissions,
  submitAssignment,
} from "../api/submissions";
import SubmitAssignmentDialog from "../components/SubmitAssignmentDialog";

function daysUntil(dueDate) {
  const diff = new Date(dueDate).getTime() - Date.now();
  const days = Math.ceil(diff / 86_400_000);
  if (days < 0) return { text: `${-days}d overdue`, color: "error" };
  if (days === 0) return { text: "Due today", color: "warning" };
  if (days === 1) return { text: "Due tomorrow", color: "warning" };
  if (days <= 7) return { text: `Due in ${days}d`, color: "warning" };
  return { text: `Due in ${days}d`, color: "default" };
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
  const [snack, setSnack] = useState(null);

  const isInstructor =
    assignment && (assignment.instructor_id === user?.id || user?.role === "admin");
  const isStudent = !!assignment && !isInstructor;

  useEffect(() => {
    async function load() {
      try {
        const a = await getAssignment(assignmentId);
        setAssignment(a);

        // Fetch course (for the title).
        getCourse(a.course_id).then(setCourse).catch(() => {});

        const isOwner = a.instructor_id === user?.id || user?.role === "admin";
        if (isOwner) {
          const all = await listAssignmentSubmissions(a.id);
          setAllSubmissions(all);
        } else {
          // Student: get their own (might be null).
          const mine = await getMySubmission(a.id).catch(() => null);
          setMySubmission(mine);
        }
      } catch (err) {
        setError(
          err.response?.data?.detail || "Could not load assignment.",
        );
      } finally {
        setLoading(false);
      }
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignmentId]);

  async function handleSubmit(file) {
    const result = await submitAssignment(assignment.id, file);
    setMySubmission(result);
    setSnack({ severity: "success", message: "Submission uploaded." });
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
      await downloadSubmission(
        s.id,
        s.original_filename || "submission",
      );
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
        `Delete "${assignment.title}"? This also deletes the attached file and all student submissions are orphaned.`,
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
      <Box sx={{ display: "flex", justifyContent: "center", mt: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return (
      <Box>
        <Button
          startIcon={<ArrowBackRoundedIcon />}
          onClick={() => navigate(-1)}
          sx={{ mb: 2 }}
        >
          Back
        </Button>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  }

  const due = daysUntil(assignment.due_date);

  return (
    <Box>
      <Button
        startIcon={<ArrowBackRoundedIcon />}
        onClick={() => navigate(-1)}
        sx={{ mb: 2 }}
      >
        Back
      </Button>

      {/* ---------- Assignment info ---------- */}
      <Paper sx={{ p: 4 }}>
        {course && (
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ cursor: "pointer", mb: 1, "&:hover": { color: "primary.main" } }}
            onClick={() => navigate(`/courses/${course.id}`)}
          >
            ← {course.title}
          </Typography>
        )}

        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={2}
          alignItems={{ xs: "flex-start", sm: "center" }}
          justifyContent="space-between"
          sx={{ mb: 2 }}
        >
          <Typography variant="h4">{assignment.title}</Typography>
          <Chip
            label={due.text}
            color={due.color === "default" ? undefined : due.color}
          />
        </Stack>

        <Stack direction="row" spacing={2} sx={{ mb: 2 }} alignItems="center">
          <Typography variant="body2" color="text.secondary">
            Due: {new Date(assignment.due_date).toLocaleString()}
          </Typography>
        </Stack>

        {assignment.instructions && (
          <Typography
            sx={{ whiteSpace: "pre-wrap", mt: 2 }}
            color="text.secondary"
          >
            {assignment.instructions}
          </Typography>
        )}

        {assignment.file_path && (
          <Box sx={{ mt: 3 }}>
            <Button
              variant="outlined"
              startIcon={<AttachFileRoundedIcon />}
              onClick={handleDownloadAttachment}
            >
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

      {/* ---------- Student section ---------- */}
      {isStudent && (
        <Paper sx={{ p: 4, mt: 3 }}>
          <Typography variant="h6" sx={{ mb: 2 }}>
            Your submission
          </Typography>
          <Divider sx={{ mb: 2 }} />

          {mySubmission ? (
            <Box>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
                <CheckCircleRoundedIcon color="success" />
                <Typography>
                  Submitted{" "}
                  <strong>
                    {new Date(mySubmission.submitted_at).toLocaleString()}
                  </strong>
                </Typography>
                {mySubmission.is_late && (
                  <Chip
                    icon={<WarningAmberRoundedIcon />}
                    label="Late"
                    color="warning"
                    size="small"
                  />
                )}
              </Stack>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                File: {mySubmission.original_filename}
              </Typography>
              <Stack direction="row" spacing={1}>
                <Button
                  variant="outlined"
                  startIcon={<DownloadRoundedIcon />}
                  onClick={() => handleDownloadSubmission(mySubmission)}
                >
                  Download my submission
                </Button>
                <Button
                  variant="contained"
                  onClick={() => setSubmitOpen(true)}
                >
                  Re-submit
                </Button>
              </Stack>
            </Box>
          ) : (
            <Box>
              <Typography color="text.secondary" sx={{ mb: 2 }}>
                You haven't submitted this assignment yet.
              </Typography>
              <Button
                variant="contained"
                size="large"
                onClick={() => setSubmitOpen(true)}
              >
                Submit your work
              </Button>
            </Box>
          )}
        </Paper>
      )}

      {/* ---------- Instructor section ---------- */}
      {isInstructor && (
        <Paper sx={{ p: 4, mt: 3 }}>
          <Typography variant="h6" sx={{ mb: 2 }}>
            Submissions ({allSubmissions.length})
          </Typography>
          <Divider sx={{ mb: 1 }} />

          {allSubmissions.length === 0 ? (
            <Box sx={{ py: 3, textAlign: "center" }}>
              <Typography color="text.secondary">
                No students have submitted yet.
              </Typography>
            </Box>
          ) : (
            <List disablePadding>
              {allSubmissions.map((s, idx) => (
                <Box key={s.id}>
                  <ListItem
                    sx={{ py: 1.5 }}
                    secondaryAction={
                      <Tooltip title="Download submission">
                        <IconButton
                          edge="end"
                          onClick={() => handleDownloadSubmission(s)}
                        >
                          <DownloadRoundedIcon />
                        </IconButton>
                      </Tooltip>
                    }
                  >
                    <ListItemIcon>
                      <PersonRoundedIcon color="primary" />
                    </ListItemIcon>
                    <ListItemText
                      primary={s.original_filename}
                      secondary={
                        <Stack direction="row" spacing={1}>
                          <Typography
                            component="span"
                            variant="caption"
                            color="text.secondary"
                          >
                            Student id: {s.student_id}
                          </Typography>
                          <Typography
                            component="span"
                            variant="caption"
                            color="text.secondary"
                          >
                            · {new Date(s.submitted_at).toLocaleString()}
                          </Typography>
                          {s.is_late && (
                            <Chip
                              label="Late"
                              size="small"
                              color="warning"
                              sx={{ height: 18 }}
                            />
                          )}
                        </Stack>
                      }
                    />
                  </ListItem>
                  {idx < allSubmissions.length - 1 && <Divider />}
                </Box>
              ))}
            </List>
          )}
        </Paper>
      )}

      {/* ---------- Submit dialog ---------- */}
      {isStudent && (
        <SubmitAssignmentDialog
          open={submitOpen}
          onClose={() => setSubmitOpen(false)}
          assignmentTitle={assignment.title}
          hasPrevious={Boolean(mySubmission)}
          onSubmit={handleSubmit}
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
