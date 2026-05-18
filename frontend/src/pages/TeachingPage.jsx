/**
 * TeachingPage — courses the current instructor owns.
 *
 * "New course" button opens CreateCourseDialog.
 */

import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Snackbar,
  Stack,
  Typography,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";

import { useAuth } from "../auth/AuthContext";
import { createCourse, deleteCourse, listCourses } from "../api/courses";
import CourseCard from "../components/CourseCard";
import CreateCourseDialog from "../components/CreateCourseDialog";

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
        message: `Course "${course.title}" deleted.`,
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
        <Typography variant="h4">Teaching</Typography>
        <Button
          variant="contained"
          startIcon={<AddRoundedIcon />}
          onClick={() => setDialogOpen(true)}
        >
          New course
        </Button>
      </Stack>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Courses you teach.
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {courses.length === 0 ? (
        <Typography color="text.secondary">
          You haven't created any courses yet. Click <strong>New course</strong> to get started.
        </Typography>
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: {
              xs: "1fr",
              sm: "1fr 1fr",
              md: "1fr 1fr 1fr",
            },
            gap: 3,
          }}
        >
          {courses.map((course) => (
            <CourseCard
              key={course.id}
              course={course}
              isOwner
              onDelete={handleDelete}
            />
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
