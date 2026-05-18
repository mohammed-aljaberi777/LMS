/**
 * DashboardPage — the home screen after login.
 *
 * Layout:
 *   - Greeting header
 *   - 3 stat cards (role-adaptive)
 *   - Two-column grid:
 *       Left:  Upcoming assignments (next 5 by due_date)
 *       Right: Recent notifications (top 5)
 *   - "Your courses" preview row (top 3 cards)
 *
 * All data is fetched in parallel on mount.
 */

import { useEffect, useMemo, useState } from "react";
import { Link as RouterLink, useNavigate } from "react-router-dom";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  Link,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";
import AssignmentRoundedIcon from "@mui/icons-material/AssignmentRounded";
import NotificationsRoundedIcon from "@mui/icons-material/NotificationsRounded";
import GroupsRoundedIcon from "@mui/icons-material/GroupsRounded";
import InboxRoundedIcon from "@mui/icons-material/InboxRounded";
import CampaignRoundedIcon from "@mui/icons-material/CampaignRounded";
import CastForEducationRoundedIcon from "@mui/icons-material/CastForEducationRounded";
import DescriptionRoundedIcon from "@mui/icons-material/DescriptionRounded";
import EventRoundedIcon from "@mui/icons-material/EventRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import PendingActionsRoundedIcon from "@mui/icons-material/PendingActionsRounded";
import VideocamRoundedIcon from "@mui/icons-material/VideocamRounded";

import { useAuth } from "../auth/AuthContext";
import { listCourses } from "../api/courses";
import { listMyEnrolledCourses } from "../api/enrollments";
import { listMyAssignments } from "../api/assignments";
import { listMyNotifications } from "../api/notifications";
import { getInstructorStats } from "../api/me";
import { listMyLiveSessions, sessionStatus } from "../api/liveSessions";
import StatCard from "../components/StatCard";
import CourseCard from "../components/CourseCard";
import LiveSessionList from "../components/LiveSessionList";

const NOTIF_ICON = {
  new_material: DescriptionRoundedIcon,
  new_assignment: AssignmentRoundedIcon,
  new_lecture: CastForEducationRoundedIcon,
  announcement: CampaignRoundedIcon,
};

function relativeTime(dateString) {
  const diff = Date.now() - new Date(dateString).getTime();
  const minutes = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return new Date(dateString).toLocaleDateString();
}

function daysUntil(dueDate) {
  const diff = new Date(dueDate).getTime() - Date.now();
  const days = Math.ceil(diff / 86_400_000);
  if (days < 0) return { text: `${-days}d overdue`, color: "error" };
  if (days === 0) return { text: "Due today", color: "warning" };
  if (days === 1) return { text: "Due tomorrow", color: "warning" };
  if (days <= 7) return { text: `Due in ${days}d`, color: "warning" };
  return { text: `Due in ${days}d`, color: "default" };
}

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [allCourses, setAllCourses] = useState([]);
  const [myCourses, setMyCourses] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [liveSessions, setLiveSessions] = useState([]);
  const [instructorStats, setInstructorStats] = useState({
    total_students: 0,
    recent_submissions: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    async function load() {
      try {
        const [
          coursesResp,
          enrolledResp,
          assignmentsResp,
          notifResp,
          statsResp,
          sessionsResp,
        ] = await Promise.all([
          listCourses().catch(() => []),
          listMyEnrolledCourses().catch(() => []),
          listMyAssignments().catch(() => []),
          listMyNotifications().catch(() => []),
          getInstructorStats().catch(() => ({
            total_students: 0,
            recent_submissions: 0,
          })),
          listMyLiveSessions().catch(() => []),
        ]);
        setAllCourses(coursesResp);
        setMyCourses(enrolledResp);
        setAssignments(assignmentsResp);
        setNotifications(notifResp);
        setInstructorStats(statsResp);
        setLiveSessions(sessionsResp);
      } catch (err) {
        setError(err.response?.data?.detail || "Failed to load dashboard.");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const role = user?.role || "student";

  // Role-aware derived data.
  const taughtCourses = useMemo(
    () => allCourses.filter((c) => c.instructor_id === user?.id),
    [allCourses, user?.id],
  );

  const upcomingAssignments = useMemo(
    () =>
      assignments
        .filter((a) => new Date(a.due_date) >= new Date(Date.now() - 86_400_000))
        .sort((a, b) => new Date(a.due_date) - new Date(b.due_date))
        .slice(0, 5),
    [assignments],
  );

  const recentNotifications = useMemo(
    () => notifications.slice(0, 5),
    [notifications],
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications],
  );

  // Live or upcoming sessions only — hide ended ones, cap at 5.
  const relevantSessions = useMemo(
    () =>
      liveSessions
        .filter((s) => sessionStatus(s) !== "ended")
        .slice(0, 5),
    [liveSessions],
  );

  // Pick which 3 courses to feature.
  const featuredCourses = useMemo(() => {
    if (role === "instructor") return taughtCourses.slice(0, 3);
    if (role === "admin") return allCourses.slice(0, 3);
    return myCourses.slice(0, 3);
  }, [role, myCourses, taughtCourses, allCourses]);

  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", mt: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      {/* ---------- Greeting ---------- */}
      <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 0.5 }}>
        <Typography variant="h4">
          Welcome back, {user?.name?.split(" ")[0]}
        </Typography>
        <Chip
          label={role}
          size="small"
          color={
            role === "admin"
              ? "secondary"
              : role === "instructor"
                ? "primary"
                : "default"
          }
          sx={{ textTransform: "capitalize" }}
        />
      </Stack>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Here's what's happening in your LMS today.
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {/* ---------- Stat cards ---------- */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "1fr 1fr 1fr" },
          gap: 2.5,
          mb: 3,
        }}
      >
        {role === "student" && (
          <>
            <StatCard
              icon={<MenuBookRoundedIcon />}
              label="Enrolled courses"
              value={myCourses.length}
              color="primary"
              to="/my-courses"
            />
            <StatCard
              icon={<AssignmentRoundedIcon />}
              label="Upcoming assignments"
              value={upcomingAssignments.length}
              color="warning"
              to="/assignments"
            />
            <StatCard
              icon={<NotificationsRoundedIcon />}
              label="Unread notifications"
              value={unreadCount}
              color="error"
              to="/notifications"
            />
          </>
        )}

        {role === "instructor" && (
          <>
            <StatCard
              icon={<CastForEducationRoundedIcon />}
              label="Courses teaching"
              value={taughtCourses.length}
              color="primary"
              to="/teaching"
            />
            <StatCard
              icon={<GroupsRoundedIcon />}
              label="Enrolled students"
              value={instructorStats.total_students}
              color="info"
            />
            <StatCard
              icon={<PendingActionsRoundedIcon />}
              label="Submissions (last 7d)"
              value={instructorStats.recent_submissions}
              color="warning"
              to="/assignments"
            />
          </>
        )}

        {role === "admin" && (
          <>
            <StatCard
              icon={<SchoolRoundedIcon />}
              label="Total courses"
              value={allCourses.length}
              color="primary"
              to="/courses"
            />
            <StatCard
              icon={<GroupsRoundedIcon />}
              label="Total enrollments"
              value={instructorStats.total_students}
              color="info"
            />
            <StatCard
              icon={<NotificationsRoundedIcon />}
              label="My notifications"
              value={notifications.length}
              color="error"
              to="/notifications"
            />
          </>
        )}
      </Box>

      {/* ---------- Two-column row: upcoming + notifications ---------- */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
          gap: 3,
          mb: 3,
        }}
      >
        {/* Upcoming assignments */}
        <Paper sx={{ p: 3 }} variant="outlined">
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            sx={{ mb: 1 }}
          >
            <Typography variant="h6">Upcoming assignments</Typography>
            <Button
              size="small"
              endIcon={<ArrowForwardRoundedIcon />}
              onClick={() => navigate("/assignments")}
            >
              See all
            </Button>
          </Stack>
          <Divider sx={{ mb: 1 }} />
          {upcomingAssignments.length === 0 ? (
            <Box sx={{ py: 3, textAlign: "center" }}>
              <EventRoundedIcon sx={{ fontSize: 40, color: "text.disabled" }} />
              <Typography color="text.secondary" sx={{ mt: 1 }}>
                Nothing due soon.
              </Typography>
            </Box>
          ) : (
            <List disablePadding>
              {upcomingAssignments.map((a) => {
                const due = daysUntil(a.due_date);
                return (
                  <ListItem key={a.id} disablePadding divider>
                    <ListItemButton
                      onClick={() => navigate(`/courses/${a.course_id}`)}
                    >
                      <ListItemIcon>
                        <AssignmentRoundedIcon color="warning" />
                      </ListItemIcon>
                      <ListItemText
                        primary={a.title}
                        secondary={new Date(a.due_date).toLocaleString()}
                      />
                      <Chip
                        label={due.text}
                        size="small"
                        color={due.color === "default" ? undefined : due.color}
                      />
                    </ListItemButton>
                  </ListItem>
                );
              })}
            </List>
          )}
        </Paper>

        {/* Recent notifications */}
        <Paper sx={{ p: 3 }} variant="outlined">
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            sx={{ mb: 1 }}
          >
            <Typography variant="h6">Recent notifications</Typography>
            <Button
              size="small"
              endIcon={<ArrowForwardRoundedIcon />}
              onClick={() => navigate("/notifications")}
            >
              See all
            </Button>
          </Stack>
          <Divider sx={{ mb: 1 }} />
          {recentNotifications.length === 0 ? (
            <Box sx={{ py: 3, textAlign: "center" }}>
              <InboxRoundedIcon sx={{ fontSize: 40, color: "text.disabled" }} />
              <Typography color="text.secondary" sx={{ mt: 1 }}>
                You're all caught up.
              </Typography>
            </Box>
          ) : (
            <List disablePadding>
              {recentNotifications.map((n) => {
                const Icon = NOTIF_ICON[n.type] || CampaignRoundedIcon;
                return (
                  <ListItem key={n.id} disablePadding divider>
                    <ListItemButton
                      onClick={() =>
                        n.course_id && navigate(`/courses/${n.course_id}`)
                      }
                      sx={{
                        bgcolor: !n.is_read ? "action.hover" : "transparent",
                      }}
                    >
                      <ListItemIcon>
                        <Icon color={!n.is_read ? "primary" : "disabled"} />
                      </ListItemIcon>
                      <ListItemText
                        primary={
                          <Typography
                            variant="body2"
                            fontWeight={!n.is_read ? 600 : 400}
                          >
                            {n.message}
                          </Typography>
                        }
                        secondary={relativeTime(n.created_at)}
                      />
                    </ListItemButton>
                  </ListItem>
                );
              })}
            </List>
          )}
        </Paper>
      </Box>

      {/* ---------- Live sessions (only show if there are any) ---------- */}
      {relevantSessions.length > 0 && (
        <Paper sx={{ p: 3, mb: 3 }} variant="outlined">
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            sx={{ mb: 2 }}
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <VideocamRoundedIcon color="error" />
              <Typography variant="h6">Live sessions</Typography>
            </Stack>
          </Stack>
          <Divider sx={{ mb: 2 }} />
          <LiveSessionList sessions={relevantSessions} />
        </Paper>
      )}

      {/* ---------- Featured courses ---------- */}
      <Paper sx={{ p: 3 }} variant="outlined">
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ mb: 2 }}
        >
          <Typography variant="h6">
            {role === "student"
              ? "Continue learning"
              : role === "instructor"
                ? "Your courses"
                : "Recent courses"}
          </Typography>
          <Button
            size="small"
            endIcon={<ArrowForwardRoundedIcon />}
            onClick={() =>
              navigate(
                role === "instructor"
                  ? "/teaching"
                  : role === "student"
                    ? "/my-courses"
                    : "/courses",
              )
            }
          >
            See all
          </Button>
        </Stack>
        {featuredCourses.length === 0 ? (
          <Box sx={{ py: 3, textAlign: "center" }}>
            <SchoolRoundedIcon sx={{ fontSize: 40, color: "text.disabled" }} />
            <Typography color="text.secondary" sx={{ mt: 1 }}>
              {role === "student"
                ? "You're not enrolled in any courses yet."
                : role === "instructor"
                  ? "You haven't created any courses yet."
                  : "No courses in the system yet."}
            </Typography>
            <Button
              variant="contained"
              size="small"
              sx={{ mt: 2 }}
              component={RouterLink}
              to={role === "instructor" ? "/teaching" : "/courses"}
            >
              {role === "instructor" ? "Create a course" : "Browse courses"}
            </Button>
          </Box>
        ) : (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: {
                xs: "1fr",
                sm: "1fr 1fr",
                md: "1fr 1fr 1fr",
              },
              gap: 2,
            }}
          >
            {featuredCourses.map((c) => (
              <CourseCard
                key={c.id}
                course={c}
                isEnrolled={
                  role === "student" &&
                  myCourses.some((mc) => mc.id === c.id)
                }
                isOwner={role !== "student" && c.instructor_id === user?.id}
              />
            ))}
          </Box>
        )}
      </Paper>
    </Box>
  );
}
