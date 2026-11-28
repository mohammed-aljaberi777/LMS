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
import { Alert, Box, Button, ButtonBase, Chip, Paper, Snackbar, Typography } from "@mui/material";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import EventBusyRoundedIcon from "@mui/icons-material/EventBusyRounded";

import { useAuth } from "../auth/AuthContext";
import {
  createAssignment,
  listMyAssignments,
} from "../api/assignments";
import { listCourses } from "../api/courses";
import CreateAssignmentDialog from "../components/CreateAssignmentDialog";
import { FONT_DISPLAY } from "../theme";
import { EmptyState, PageHeader, PageSkeleton } from "../components/ui";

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
      <PageSkeleton variant="list" />
    );
  }

  return (
    <Box>
      <PageHeader
        title="Assignments"
        description={
          user?.role === "student"
            ? "Assignments from courses you're enrolled in."
            : user?.role === "instructor"
              ? "Assignments across your courses."
              : "All assignments in the system."
        }
        actions={
          isInstructor && (
            <Button
              variant="contained"
              startIcon={<AddRoundedIcon />}
              onClick={() => setDialogOpen(true)}
            >
              New assignment
            </Button>
          )
        }
      />

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {sortedAssignments.length === 0 ? (
        <Paper>
          <EmptyState
            icon={EventBusyRoundedIcon}
            title="No assignments yet"
            description={
              user?.role === "student"
                ? "Enrol in a course to receive assignments."
                : "Click “New assignment” to create one."
            }
          />
        </Paper>
      ) : (
        <Paper sx={{ overflow: "hidden" }}>
          {sortedAssignments.map((a) => {
            const due = daysUntil(a.due_date);
            const d = new Date(a.due_date);
            return (
              <ButtonBase
                key={a.id}
                onClick={() => navigate(`/assignments/${a.id}`)}
                sx={{
                  width: "100%",
                  justifyContent: "flex-start",
                  textAlign: "left",
                  gap: 2,
                  px: { xs: 2, sm: 3 },
                  py: 2,
                  fontFamily: "inherit",
                  borderTop: 1,
                  borderColor: "divider",
                  transition: "background-color .12s",
                  "&:first-of-type": { borderTop: 0 },
                  "&:hover, &.Mui-focusVisible": { bgcolor: "action.hover" },
                  "&:hover .row-arrow": { opacity: 1, transform: "none" },
                }}
              >
                <Box
                  sx={{
                    width: 46,
                    py: 0.5,
                    flexShrink: 0,
                    textAlign: "center",
                    borderRadius: 2,
                    border: 1,
                    borderColor: "divider",
                    bgcolor: "background.default",
                  }}
                >
                  <Typography
                    sx={{
                      fontSize: 10,
                      fontWeight: 600,
                      letterSpacing: "0.06em",
                      textTransform: "uppercase",
                      color: due.color === "error" ? "error.main" : "text.secondary",
                      lineHeight: 1.5,
                    }}
                  >
                    {d.toLocaleDateString([], { month: "short" })}
                  </Typography>
                  <Typography sx={{ fontFamily: FONT_DISPLAY, fontSize: 20, lineHeight: 1.1 }}>
                    {d.getDate()}
                  </Typography>
                </Box>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="subtitle1" noWrap sx={{ fontWeight: 600 }}>
                    {a.title}
                  </Typography>
                  <Typography variant="caption" noWrap sx={{ color: "text.secondary", display: "block" }}>
                    Due {d.toLocaleString()}
                  </Typography>
                </Box>
                <Chip
                  label={due.text}
                  size="small"
                  color={due.color === "default" ? undefined : due.color}
                />
                <ChevronRightRoundedIcon
                  className="row-arrow"
                  sx={{
                    display: { xs: "none", sm: "block" },
                    fontSize: 18,
                    color: "text.disabled",
                    opacity: 0,
                    transform: "translateX(-4px)",
                    transition: "opacity .15s, transform .15s",
                  }}
                />
              </ButtonBase>
            );
          })}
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
