/**
 * AttendancePage — URL: /attendance (sidebar "Attendance")
 *
 * Student: one card per course — absences used / allowed, a bar, and the state
 *          (OK · Warning · NG). Click → every class of that course.
 * Teacher: the courses they teach → the attendance register.
 */

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Box, Chip, LinearProgress, Paper, Stack, Typography } from "@mui/material";

import { useAuth } from "../auth/AuthContext";
import { getMyAttendance, STATE } from "../api/attendance";
import { listCourses } from "../api/courses";
import { apiError } from "../api/gradebooks";
import { CourseCover, EmptyState, PageHeader, PageSkeleton, cardGrid } from "../components/ui";

export function AbsenceBar({ summary }) {
  const used = summary.allowed ? Math.min(100, (summary.absences / summary.allowed) * 100) : summary.absences ? 100 : 0;
  const color = summary.state === "ng" ? "error" : summary.state === "warning" ? "warning" : "success";
  return <LinearProgress variant="determinate" value={used} color={color} sx={{ height: 8, borderRadius: 4 }} />;
}

export function SummaryLine({ summary }) {
  if (summary.state === "ng")
    return <>Absences: <strong>{summary.absences}</strong> of {summary.allowed} allowed — limit exceeded.</>;
  return (
    <>
      Absences: <strong>{summary.absences}</strong> of {summary.allowed} allowed ·{" "}
      <strong>{summary.remaining}</strong> more allowed
    </>
  );
}

export default function AttendancePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const teacher = user?.role === "instructor" || user?.role === "admin";

  useEffect(() => {
    const load = teacher
      ? listCourses().then((all) => all.filter((c) => user.role === "admin" || c.instructor_id === user.id))
      : getMyAttendance();
    load.then(setItems).catch((err) => setError(apiError(err, "Could not load attendance.")));
  }, [teacher, user]);

  if (!items && !error) return <PageSkeleton variant="cards" />;

  return (
    <>
      <PageHeader title="Attendance"
        description={teacher ? "Your courses — open one to see and edit its register." : "Your absences in every course. Above the limit means NG."} />
      {error && <Alert severity="error">{error}</Alert>}
      {items?.length === 0 && <EmptyState title="No courses yet" description={teacher ? "Create a course first." : "Enrol in a course to see your attendance."} />}
      <Box sx={cardGrid}>
        {items?.map((it) =>
          teacher ? (
            <Paper key={it.id} sx={{ overflow: "hidden", cursor: "pointer" }} onClick={() => navigate(`/attendance/course/${it.id}`)}>
              <CourseCover title={it.title} src={it.thumbnail_url} height={110} />
              <Box sx={{ p: 2 }}>
                <Typography sx={{ fontWeight: 600 }} noWrap>{it.title}</Typography>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>Open the register</Typography>
              </Box>
            </Paper>
          ) : (
            <Paper key={it.course_id} sx={{ overflow: "hidden", cursor: "pointer" }} onClick={() => navigate(`/attendance/${it.course_id}`)}>
              <CourseCover title={it.course_title} src={it.thumbnail_url} height={110} />
              <Stack spacing={1} sx={{ p: 2 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                  <Typography sx={{ fontWeight: 600, flexGrow: 1 }} noWrap>{it.course_title}</Typography>
                  <Chip size="small" color={STATE[it.summary.state].color} label={it.summary.state === "ng" ? "NG" : STATE[it.summary.state].label} />
                </Stack>
                <AbsenceBar summary={it.summary} />
                <Typography variant="body2" sx={{ color: "text.secondary" }}><SummaryLine summary={it.summary} /></Typography>
              </Stack>
            </Paper>
          ),
        )}
      </Box>
    </>
  );
}
