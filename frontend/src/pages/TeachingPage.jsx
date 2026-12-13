/**
 * TeachingPage — courses the current instructor owns.
 *
 * "New course" button opens CreateCourseDialog.
 */

import { useEffect, useState } from "react";
import { Alert, Box, Button, Paper, Snackbar } from "@mui/material";
import CastForEducationRoundedIcon from "@mui/icons-material/CastForEducationRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";

import { useAuth } from "../auth/AuthContext";
import { createCourse, deleteCourse, listCourses } from "../api/courses";
import CourseCard from "../components/CourseCard";
import CreateCourseDialog from "../components/CreateCourseDialog";
import { EmptyState, PageHeader, PageSkeleton, cardGrid } from "../components/ui";

export default function TeachingPage() {
  const { user } = useAuth();
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [snack, setSnack] = useState(null);

  useEffect(() => {
    listCourses()
      .then((all) =>
        setCourses(all.filter((c) => c.instructor_id === user?.id)),
      )
      .catch((err) =>
        setError(err.response?.data?.detail || "Failed to load courses."),
      )
      .finally(() => setLoading(false));
  }, [user?.id]);

  async function handleCreate(payload) {
    const created = await createCourse(payload);
    setCourses((prev) => [created, ...prev]);
    setSnack({ severity: "success", message: `Course "${created.title}" created.` });
  }

  async function handleDelete(course) {
    try {
      await deleteCourse(course.id);
      setCourses((prev) => prev.filter((c) => c.id !== course.id));
      setSnack({
        severity: "success",
        message: `"${course.title}" moved to Deleted items — you can restore it from there.`,
      });
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Failed to delete course.",
      });
    }
  }

  if (loading) {
    return (
      <PageSkeleton variant="cards" />
    );
  }

  return (
    <Box>
      <PageHeader
        title="Teaching"
        description="Courses you teach. Open one to add materials, quizzes and live sessions."
        actions={
          <Button
            variant="contained"
            startIcon={<AddRoundedIcon />}
            onClick={() => setDialogOpen(true)}
          >
            New course
          </Button>
        }
      />

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {courses.length === 0 ? (
        <Paper>
          <EmptyState
            icon={CastForEducationRoundedIcon}
            title="You haven't created any courses yet"
            description="Create your first course, then add materials, assignments and quizzes."
            action={
              <Button
                variant="contained"
                startIcon={<AddRoundedIcon />}
                onClick={() => setDialogOpen(true)}
              >
                New course
              </Button>
            }
          />
        </Paper>
      ) : (
        <Box sx={cardGrid}>
          {courses.map((course) => (
            <CourseCard key={course.id} course={course} isOwner onDelete={handleDelete} />
          ))}
        </Box>
      )}

      <CreateCourseDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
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
