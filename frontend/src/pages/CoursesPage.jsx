/**
 * CoursesPage — browse all courses with search + category filter.
 *
 * Search and category state drive a refetch (debounced ~300ms for search).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  InputAdornment,
  Paper,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";

import { useAuth } from "../auth/AuthContext";
import { listCourses } from "../api/courses";
import {
  enrollInCourse,
  listMyEnrolledCourses,
} from "../api/enrollments";
import { listCategories } from "../api/categories";
import CourseCard from "../components/CourseCard";

const ALL = "__all__";

export default function CoursesPage() {
  const { user } = useAuth();

  const [courses, setCourses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [enrolledIds, setEnrolledIds] = useState(new Set());

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState(ALL);

  const [loading, setLoading] = useState(true);
  const [refetching, setRefetching] = useState(false);
  const [error, setError] = useState(null);
  const [enrollingId, setEnrollingId] = useState(null);
  const [snack, setSnack] = useState(null);

  const debounceTimerRef = useRef();

  // Debounce search input → debouncedSearch.
  useEffect(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(
      () => setDebouncedSearch(search),
      300,
    );
    return () => clearTimeout(debounceTimerRef.current);
  }, [search]);

  // Initial load: fetch enrolled + categories once.
  useEffect(() => {
    async function loadOnce() {
      try {
        const [mine, cats] = await Promise.all([
          listMyEnrolledCourses().catch(() => []),
          listCategories().catch(() => []),
        ]);
        setEnrolledIds(new Set(mine.map((c) => c.id)));
        setCategories(cats);
      } catch (err) {
        setError(err.response?.data?.detail || "Failed to load.");
      }
    }
    loadOnce();
  }, []);

  // Refetch courses whenever search or category changes.
  useEffect(() => {
    let cancelled = false;
    async function fetchCourses() {
      if (loading) {
        // first load
      } else {
        setRefetching(true);
      }
      try {
        const list = await listCourses({
          search: debouncedSearch,
          category: activeCategory === ALL ? undefined : activeCategory,
        });
        if (!cancelled) setCourses(list);
      } catch (err) {
        if (!cancelled)
          setError(err.response?.data?.detail || "Failed to load courses.");
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefetching(false);
        }
      }
    }
    fetchCourses();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, activeCategory]);

  async function handleEnroll(courseId) {
    setEnrollingId(courseId);
    try {
      await enrollInCourse(courseId);
      setEnrolledIds((prev) => {
        const next = new Set(prev);
        next.add(courseId);
        return next;
      });
      setSnack({ severity: "success", message: "Enrolled successfully." });
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Enrolment failed.",
      });
    } finally {
      setEnrollingId(null);
    }
  }

  const hasFilters = useMemo(
    () => Boolean(debouncedSearch) || activeCategory !== ALL,
    [debouncedSearch, activeCategory],
  );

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
        Courses
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Browse all available courses. Enrol to access materials and assignments.
      </Typography>

      {/* ---------- Search bar ---------- */}
      <TextField
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by title or description…"
        fullWidth
        size="small"
        sx={{ mb: 2, maxWidth: 480 }}
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <SearchRoundedIcon color="action" />
            </InputAdornment>
          ),
          endAdornment: refetching ? (
            <InputAdornment position="end">
              <CircularProgress size={18} />
            </InputAdornment>
          ) : null,
        }}
      />

      {/* ---------- Category filter chips ---------- */}
      {categories.length > 0 && (
        <Stack
          direction="row"
          spacing={1}
          sx={{
            mb: 3,
            flexWrap: "wrap",
            gap: 1,
            "& > *": { mb: 0 },
          }}
        >
          <Chip
            label="All"
            color={activeCategory === ALL ? "primary" : "default"}
            variant={activeCategory === ALL ? "filled" : "outlined"}
            onClick={() => setActiveCategory(ALL)}
            sx={{ fontWeight: 600 }}
          />
          {categories.map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              color={activeCategory === c.name ? "primary" : "default"}
              variant={activeCategory === c.name ? "filled" : "outlined"}
              onClick={() => setActiveCategory(c.name)}
              sx={{ fontWeight: 500 }}
            />
          ))}
        </Stack>
      )}

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {courses.length === 0 ? (
        <Paper sx={{ p: 6, textAlign: "center" }} variant="outlined">
          <SchoolRoundedIcon sx={{ fontSize: 56, color: "text.disabled" }} />
          <Typography variant="body1" sx={{ mt: 1 }}>
            {hasFilters
              ? "No courses match your filters."
              : "No courses available yet."}
          </Typography>
          {hasFilters && (
            <Typography variant="body2" color="text.secondary">
              Try a different search or category.
            </Typography>
          )}
        </Paper>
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
              isEnrolled={enrolledIds.has(course.id)}
              isOwner={course.instructor_id === user?.id}
              onEnroll={() => handleEnroll(course.id)}
              enrolling={enrollingId === course.id}
            />
          ))}
        </Box>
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
