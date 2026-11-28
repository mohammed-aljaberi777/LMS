/**
 * MyCoursesPage — courses the current user is enrolled in.
 * Each card is always "Enrolled".
 */

import { useEffect, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import { Alert, Box, Button, Paper } from "@mui/material";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";

import { listMyEnrolledCourses } from "../api/enrollments";
import CourseCard from "../components/CourseCard";
import { EmptyState, PageHeader, PageSkeleton, cardGrid } from "../components/ui";

export default function MyCoursesPage() {
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    listMyEnrolledCourses()
      .then(setCourses)
      .catch((err) =>
        setError(err.response?.data?.detail || "Failed to load courses."),
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <PageSkeleton variant="cards" />
    );
  }

  return (
    <Box>
      <PageHeader
        title="My Learning"
        description="Courses you're enrolled in."
        actions={
          <Button component={RouterLink} to="/courses" variant="outlined">
            Browse courses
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
            icon={MenuBookRoundedIcon}
            title="You're not enrolled in any courses yet"
            description="Find a course in the catalogue and enrol to see it here."
            action={
              <Button component={RouterLink} to="/courses" variant="contained">
                Browse courses
              </Button>
            }
          />
        </Paper>
      ) : (
        <Box sx={cardGrid}>
          {courses.map((course) => (
            <CourseCard key={course.id} course={course} isEnrolled />
          ))}
        </Box>
      )}
    </Box>
  );
}
