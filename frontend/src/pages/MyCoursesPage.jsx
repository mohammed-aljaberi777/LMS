/**
 * MyCoursesPage — courses the current user is enrolled in.
 * Each card is always "Enrolled".
 */

import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  CircularProgress,
  Typography,
} from "@mui/material";

import { listMyEnrolledCourses } from "../api/enrollments";
import CourseCard from "../components/CourseCard";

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
      <Box sx={{ display: "flex", justifyContent: "center", mt: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      <Typography variant="h4" gutterBottom>
        My Learning
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Courses you're enrolled in.
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {courses.length === 0 ? (
        <Typography color="text.secondary">
          You're not enrolled in any courses yet. Browse the{" "}
          <strong>Courses</strong> page to find one.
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
            <CourseCard key={course.id} course={course} isEnrolled />
          ))}
        </Box>
      )}
    </Box>
  );
}
