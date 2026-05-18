/**
 * AssignmentsPage — list of assignments relevant to me.
 *
 * Students: assignments from courses they're enrolled in.
 * Instructors: assignments they've created (across all their courses).
 *              + a "New assignment" button that opens a dialog.
 * Admins: all assignments.
 *
 * Each row shows the due date with a color chip.
 */

import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Snackbar,
  Stack,
  Typography,
} from "@mui/material";
import AssignmentRoundedIcon from "@mui/icons-material/AssignmentRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import EventBusyRoundedIcon from "@mui/icons-material/EventBusyRounded";

import { useAuth } from "../auth/AuthContext";
import {
  createAssignment,
  listMyAssignments,
} from "../api/assignments";
import { listCourses } from "../api/courses";
import CreateAssignmentDialog from "../components/CreateAssignmentDialog";

function daysUntil(dueDate) {
  const diff = new Date(dueDate).getTime() - Date.now();
  const days = Math.ceil(diff / 86_400_000);
  if (days < 0) return { text: `${-days}d overdue`, color: "error" };
  if (days === 0) return { text: "Due today", color: "warning" };
  if (days === 1) return { text: "Due tomorrow", color: "warning" };
  if (days <= 7) return { text: `Due in ${days}d`, color: "warning" };
  return { text: `Due in ${days}d`, color: "default" };
}

export default function AssignmentsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [assignments, setAssignments] = useState([]);
  const [myCourses, setMyCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [snack, setSnack] = useState(null);

  const isInstructor = user?.role === "instructor" || user?.role === "admin";

  useEffect(() => {
    async function load() {
      try {
        const [as, courses] = await Promise.all([
          listMyAssignments(),
          isInstructor ? listCourses() : Promise.resolve([]),
        ]);
        setAssignments(as);
        setMyCourses(
          isInstructor ? courses.filter((c) => c.instructor_id === user?.id) : [],
        );
      } catch (err) {
        setError(
          err.response?.data?.detail || "Failed to load assignments.",
        );
      } finally {
        setLoading(false);
      }
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Sort assignments by due_date ascending.
  const sortedAssignments = useMemo(
    () =>
      [...assignments].sort(
        (a, b) => new Date(a.due_date) - new Date(b.due_date),
      ),
    [assignments],
  );

  async function handleCreate(payload) {
    const created = await createAssignment(payload);
    setAssignments((prev) => [created, ...prev]);
    setSnack({
      severity: "success",
      message: `Assignment "${created.title}" created.`,
    });
  }

  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", mt: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        alignItems={{ xs: "flex-start", sm: "center" }}
        justifyContent="space-between"
        spacing={1}
        sx={{ mb: 1 }}
      >
        <Typography variant="h4">Assignments</Typography>
        {isInstructor && (
          <Button
            variant="contained"
            startIcon={<AddRoundedIcon />}
            onClick={() => setDialogOpen(true)}
          >
            New assignment
          </Button>
        )}
      </Stack>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        {user?.role === "student"
          ? "Assignments from courses you're enrolled in."
          : user?.role === "instructor"
            ? "Assignments across your courses."
            : "All assignments in the system."}
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {sortedAssignments.length === 0 ? (
        <Paper sx={{ p: 6, textAlign: "center" }} variant="outlined">
          <EventBusyRoundedIcon
            sx={{ fontSize: 56, color: "text.disabled" }}
          />
          <Typography variant="body1" sx={{ mt: 1 }}>
            No assignments yet.
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {user?.role === "student"
              ? "Enrol in a course to receive assignments."
              : "Click 'New assignment' to create one."}
          </Typography>
        </Paper>
      ) : (
        <Paper variant="outlined">
          <List disablePadding>
            {sortedAssignments.map((a, idx) => {
              const due = daysUntil(a.due_date);
              return (
                <Box key={a.id}>
                  <ListItem disablePadding>
                    <ListItemButton
                      onClick={() => navigate(`/assignments/${a.id}`)}
                      sx={{ py: 2 }}
                    >
                      <ListItemIcon>
                        <AssignmentRoundedIcon color="warning" />
                      </ListItemIcon>
                      <ListItemText
                        primary={a.title}
                        secondary={
                          <Stack direction="row" spacing={1} sx={{ mt: 0.5 }}>
                            <Typography
                              component="span"
                              variant="caption"
                              color="text.secondary"
                            >
                              Due {new Date(a.due_date).toLocaleString()}
                            </Typography>
                          </Stack>
                        }
                      />
                      <Chip
                        label={due.text}
                        size="small"
                        color={due.color === "default" ? undefined : due.color}
                      />
                    </ListItemButton>
                  </ListItem>
                  {idx < sortedAssignments.length - 1 && <Divider />}
                </Box>
              );
            })}
          </List>
        </Paper>
      )}

      <CreateAssignmentDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        courses={myCourses}
        onCreate={handleCreate}
      />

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
