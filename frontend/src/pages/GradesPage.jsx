/**
 * GradesPage — URL: /grades
 *
 * Teacher: one card per course they teach, with the gradebook status.
 * Student: "My Grades" — one card per enrolled course (StudentGradesList).
 */

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Box, Button, Card, CardActionArea, Chip, Stack, Typography } from "@mui/material";
import GradingRoundedIcon from "@mui/icons-material/GradingRounded";
import PeopleAltRoundedIcon from "@mui/icons-material/PeopleAltRounded";
import ViewListRoundedIcon from "@mui/icons-material/ViewListRounded";

import { GRADEBOOK_STATUS, apiError, listMyGradebooks } from "../api/gradebooks";
import { CourseCover, EmptyState, PageHeader, PageSkeleton, cardGrid } from "../components/ui";
import StudentGradesList from "../components/grades/StudentGradesList";
import { useAuth } from "../auth/AuthContext";

export default function GradesPage() {
  const { user } = useAuth();
  return user?.role === "student" ? <StudentGradesList /> : <TeacherGrades />;
}

function TeacherGrades() {
  const navigate = useNavigate();
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    listMyGradebooks()
      .then(setBooks)
      .catch((err) => setError(apiError(err, "Could not load your courses.")))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <PageSkeleton variant="cards" />;

  return (
    <Box>
      <PageHeader
        eyebrow="Teaching"
        title="Grades"
        description="Set up how each course is assessed, enter marks, and publish final results."
      />

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {books.length === 0 && !error ? (
        <EmptyState
          icon={GradingRoundedIcon}
          title="No courses yet"
          description="Create a course first — each course gets its own gradebook."
          action={
            <Button variant="contained" onClick={() => navigate("/teaching")}>
              Go to Teaching
            </Button>
          }
        />
      ) : (
        <Box sx={cardGrid}>
          {books.map((b) => {
            const st = GRADEBOOK_STATUS[b.status];
            return (
              <Card key={b.course_id} variant="outlined">
                <CardActionArea onClick={() => navigate(`/courses/${b.course_id}/grades`)} sx={{ height: "100%" }}>
                  <CourseCover title={b.course_title} src={b.thumbnail_url} height={110} />
                  <Box sx={{ p: 2.25 }}>
                    <Stack direction="row" spacing={1} sx={{ justifyContent: "space-between", alignItems: "flex-start", mb: 1.5 }}>
                      <Typography variant="subtitle1" sx={{ fontWeight: 600, lineHeight: 1.3 }}>
                        {b.course_title}
                      </Typography>
                      <Chip size="small" label={st.label} color={st.color} variant={b.status === "not_configured" ? "outlined" : "filled"} />
                    </Stack>
                    <Stack direction="row" spacing={2} sx={{ color: "text.secondary" }}>
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                        <PeopleAltRoundedIcon sx={{ fontSize: 16 }} />
                        <Typography variant="caption">{b.student_count} students</Typography>
                      </Stack>
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                        <ViewListRoundedIcon sx={{ fontSize: 16 }} />
                        <Typography variant="caption">
                          {b.component_count ? `${b.component_count} assessment items` : "No items yet"}
                        </Typography>
                      </Stack>
                    </Stack>
                  </Box>
                </CardActionArea>
              </Card>
            );
          })}
        </Box>
      )}
    </Box>
  );
}
