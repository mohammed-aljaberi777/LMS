/**
 * StudentGradesList — the student's /grades page: one card per enrolled course.
 *   Published → official letter + %      Incomplete → "I"
 *   Draft     → how many items the teacher has shared so far
 *   Not set up → "No grades yet"
 */

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Box, Button, Card, CardActionArea, Chip, LinearProgress, Stack, Typography } from "@mui/material";
import GradingRoundedIcon from "@mui/icons-material/GradingRounded";
import HourglassTopRoundedIcon from "@mui/icons-material/HourglassTopRounded";

import { apiError, listMyGrades } from "../../api/gradebooks";
import { CourseCover, EmptyState, PageHeader, PageSkeleton, cardGrid } from "../ui";

const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

function ResultBadge({ g }) {
  const r = g.result;
  if (r?.incomplete) return <Chip label="I · Incomplete" color="warning" sx={{ fontWeight: 700 }} />;
  if (r?.letter)
    return (
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Chip label={r.letter} color={r.passed ? "primary" : "error"} sx={{ fontWeight: 800, fontSize: 15, minWidth: 48 }} />
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {fmt(r.final_percent)}%
        </Typography>
      </Stack>
    );
  return null;
}

export default function StudentGradesList() {
  const navigate = useNavigate();
  const [grades, setGrades] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    listMyGrades()
      .then(setGrades)
      .catch((err) => setError(apiError(err, "Could not load your grades.")))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <PageSkeleton variant="cards" />;

  return (
    <Box>
      <PageHeader
        eyebrow="My learning"
        title="My Grades"
        description="Marks your teachers have shared, and your official results once they're published."
      />
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {grades.length === 0 && !error ? (
        <EmptyState
          icon={GradingRoundedIcon}
          title="No courses yet"
          description="Enrol in a course — your grades will appear here."
          action={<Button variant="contained" onClick={() => navigate("/courses")}>Browse courses</Button>}
        />
      ) : (
        <Box sx={cardGrid}>
          {grades.map((g) => (
            <Card key={g.course_id} variant="outlined">
              <CardActionArea onClick={() => navigate(`/my-grades/${g.course_id}`)} sx={{ height: "100%" }}>
                <CourseCover title={g.course_title} src={g.thumbnail_url} height={110} />
                <Box sx={{ p: 2.25 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 600, lineHeight: 1.3, mb: 1.5 }}>
                    {g.course_title}
                  </Typography>

                  {g.result ? (
                    <Stack spacing={0.5}>
                      <ResultBadge g={g} />
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>
                        Official result
                      </Typography>
                    </Stack>
                  ) : g.status === "not_configured" || g.total_count === 0 ? (
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                      No grades yet
                    </Typography>
                  ) : (
                    <Stack spacing={0.75}>
                      <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "text.secondary" }}>
                        <HourglassTopRoundedIcon sx={{ fontSize: 16 }} />
                        <Typography variant="body2">
                          {g.visible_count} of {g.total_count} marks shared · final result pending
                        </Typography>
                      </Stack>
                      <LinearProgress
                        variant="determinate"
                        value={(g.visible_count / g.total_count) * 100}
                        sx={{ height: 6, borderRadius: 3 }}
                      />
                    </Stack>
                  )}
                </Box>
              </CardActionArea>
            </Card>
          ))}
        </Box>
      )}
    </Box>
  );
}
