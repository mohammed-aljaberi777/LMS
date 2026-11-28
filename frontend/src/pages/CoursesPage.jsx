/**
 * CoursesPage — browse all courses with search + category filter.
 *
 * Search and category state drive a refetch (debounced ~300ms for search).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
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
import { EmptyState, PageHeader, PageSkeleton, cardGrid } from "../components/ui";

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
      <PageSkeleton variant="cards" />
    );
  }

  return (
    <Box>
      <PageHeader
        title="Courses"
        description="Browse everything on offer. Enrol to unlock materials, assignments and discussion."
      />

      {/* ---------- Search + category filters ---------- */}
      <Stack
        direction={{ xs: "column", md: "row" }}
        spacing={2}
        sx={{ alignItems: { md: "center" }, mb: 3 }}
      >
        <TextField
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by title or description…"
          size="small"
          sx={{ width: { xs: "100%", md: 320 }, flexShrink: 0 }}
          slotProps={{
            htmlInput: { "aria-label": "Search courses" },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRoundedIcon sx={{ fontSize: 19, color: "text.disabled" }} />
                </InputAdornment>
              ),
              endAdornment: refetching ? (
                <InputAdornment position="end">
                  <CircularProgress size={16} />
                </InputAdornment>
              ) : null,
            },
          }}
        />

        {categories.length > 0 && (
          <Stack
            direction="row"
            spacing={0.75}
            sx={{
              overflowX: "auto",
              py: 0.5,
              mx: { xs: -2, sm: 0 },
              px: { xs: 2, sm: 0 },
              scrollbarWidth: "none",
              "&::-webkit-scrollbar": { display: "none" },
              "& > *": { flexShrink: 0 },
            }}
          >
            <Chip
              label="All"
              color={activeCategory === ALL ? "primary" : "default"}
              variant={activeCategory === ALL ? "filled" : "outlined"}
              onClick={() => setActiveCategory(ALL)}
              sx={{ fontWeight: 600, height: 30, px: 0.5 }}
            />
            {categories.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                color={activeCategory === c.name ? "primary" : "default"}
                variant={activeCategory === c.name ? "filled" : "outlined"}
                onClick={() => setActiveCategory(c.name)}
                sx={{ fontWeight: activeCategory === c.name ? 600 : 500, height: 30, px: 0.5 }}
              />
            ))}
          </Stack>
        )}
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {courses.length === 0 ? (
        <Paper>
          <EmptyState
            icon={hasFilters ? SearchRoundedIcon : SchoolRoundedIcon}
            title={hasFilters ? "No courses match your filters" : "No courses available yet"}
            description={
              hasFilters
                ? "Try a different search term or category."
                : "Check back soon — new courses will appear here."
            }
            action={
              hasFilters && (
                <Button
                  variant="outlined"
                  onClick={() => {
                    setSearch("");
                    setActiveCategory(ALL);
                  }}
                >
                  Clear filters
                </Button>
              )
            }
          />
        </Paper>
      ) : (
        <>
          <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 1.5 }}>
            {courses.length} course{courses.length === 1 ? "" : "s"}
          </Typography>
          <Box
            sx={{
              ...cardGrid,
              opacity: refetching ? 0.6 : 1,
              transition: "opacity .2s",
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
        </>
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
