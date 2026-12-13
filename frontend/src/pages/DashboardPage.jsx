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
import { Alert, Box, Button, ButtonBase, Chip, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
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
import GradingRoundedIcon from "@mui/icons-material/GradingRounded";
import QuizRoundedIcon from "@mui/icons-material/QuizRounded";
import ForumRoundedIcon from "@mui/icons-material/ForumRounded";
import ChatBubbleRoundedIcon from "@mui/icons-material/ChatBubbleRounded";
import WorkspacePremiumRoundedIcon from "@mui/icons-material/WorkspacePremiumRounded";
import PublishedWithChangesRoundedIcon from "@mui/icons-material/PublishedWithChangesRounded";
import AccountTreeRoundedIcon from "@mui/icons-material/AccountTreeRounded";
import AlarmRoundedIcon from "@mui/icons-material/AlarmRounded";
import FactCheckRoundedIcon from "@mui/icons-material/FactCheckRounded";
import EventBusyRoundedIcon from "@mui/icons-material/EventBusyRounded";

import { useAuth } from "../auth/AuthContext";
import { listCourses } from "../api/courses";
import { listMyEnrolledCourses } from "../api/enrollments";
import { listMyAssignments } from "../api/assignments";
import { listMyNotifications } from "../api/notifications";
import { getInstructorStats } from "../api/me";
import { listMyLiveSessions, sessionStatus } from "../api/liveSessions";
import StatCard, { StatGroup } from "../components/StatCard";
import { EmptyState, PageSkeleton, Section, cardGrid } from "../components/ui";
import { FONT_DISPLAY } from "../theme";
import { relativeTime } from "../utils/time";
import CourseCard from "../components/CourseCard";
import LiveSessionList from "../components/LiveSessionList";

const NOTIF_ICON = {
  new_material: DescriptionRoundedIcon,
  new_assignment: AssignmentRoundedIcon,
  new_lecture: CastForEducationRoundedIcon,
  announcement: CampaignRoundedIcon,
  grade_posted: GradingRoundedIcon,
  new_quiz: QuizRoundedIcon,
  forum_thread: ForumRoundedIcon,
  forum_reply: ChatBubbleRoundedIcon,
  grade_published: GradingRoundedIcon,
  final_grades: WorkspacePremiumRoundedIcon,
  grade_corrected: PublishedWithChangesRoundedIcon,
  new_project: AccountTreeRoundedIcon,
  session_reminder: AlarmRoundedIcon,
  session_changed: EventBusyRoundedIcon,
  attendance: FactCheckRoundedIcon,
};

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function SeeAll({ onClick }) {
  return (
    <Button
      size="small"
      color="inherit"
      endIcon={<ArrowForwardRoundedIcon />}
      onClick={onClick}
      sx={{
        color: "text.secondary",
        mr: -1,
        "& .MuiButton-endIcon": { transition: "transform .2s" },
        "&:hover": { color: "text.primary" },
        "&:hover .MuiButton-endIcon": { transform: "translateX(3px)" },
      }}
    >
      See all
    </Button>
  );
}

/** Calendar-style date block used in the assignments list. */
function DateBlock({ date }) {
  const d = new Date(date);
  return (
    <Box
      sx={{
        width: 44,
        py: 0.5,
        flexShrink: 0,
        textAlign: "center",
        borderRadius: 2,
        border: 1,
        borderColor: "divider",
        bgcolor: "background.default",
      }}
    >
      <Typography
        sx={{
          fontSize: 10,
          fontWeight: 600,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          color: "text.secondary",
          lineHeight: 1.5,
        }}
      >
        {d.toLocaleDateString([], { month: "short" })}
      </Typography>
      <Typography sx={{ fontFamily: FONT_DISPLAY, fontSize: 19, lineHeight: 1.1 }}>
        {d.getDate()}
      </Typography>
    </Box>
  );
}

const rowSx = {
  width: "100%",
  justifyContent: "flex-start",
  textAlign: "left",
  gap: 2,
  px: { xs: 2.5, sm: 3 },
  py: 1.75,
  fontFamily: "inherit",
  borderTop: 1,
  borderColor: "divider",
  transition: "background-color .12s",
  "&:first-of-type": { borderTop: 0 },
  "&:hover, &.Mui-focusVisible": { bgcolor: "action.hover" },
};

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
    return <PageSkeleton variant="cards" />;
  }

  const today = new Date().toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <Box>
      {/* ---------- Greeting ---------- */}
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={2}
        sx={{ alignItems: { xs: "flex-start", sm: "flex-end" }, justifyContent: "space-between", mb: { xs: 3, md: 4 } }}
      >
        <Box>
          <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", mb: 0.75 }}>
            <Typography sx={{ color: "text.secondary" }} variant="overline">
              {today}
            </Typography>
            <Chip
              label={role}
              size="small"
              color={role === "admin" ? "secondary" : role === "instructor" ? "primary" : "default"}
              sx={{ textTransform: "capitalize" }}
            />
          </Stack>
          <Typography variant="h3" component="h1" sx={{ fontSize: { xs: "1.75rem", sm: "2.25rem" } }}>
            {greeting()}, {user?.name?.split(" ")[0]}
          </Typography>
          <Typography sx={{ color: "text.secondary", mt: 0.75 }}>
            {role === "student"
              ? upcomingAssignments.length > 0
                ? `You have ${upcomingAssignments.length} assignment${upcomingAssignments.length === 1 ? "" : "s"} coming up.`
                : "Nothing due soon — a good day to get ahead."
              : role === "instructor"
                ? "Here's how your courses are doing."
                : "Here's an overview of the platform."}
          </Typography>
        </Box>
        <Button
          component={RouterLink}
          to={role === "instructor" ? "/teaching" : "/courses"}
          variant="outlined"
        >
          {role === "instructor" ? "Manage courses" : "Browse courses"}
        </Button>
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {/* ---------- Key numbers ---------- */}
      <Box sx={{ mb: 3 }}>
        <StatGroup>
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
        </StatGroup>
      </Box>

      {/* ---------- Live sessions (only show if there are any) ---------- */}
      {relevantSessions.length > 0 && (
        <Section
          title="Live sessions"
          icon={<VideocamRoundedIcon sx={{ fontSize: 20, color: "error.main" }} />}
          sx={{ mb: 3 }}
        >
          <LiveSessionList sessions={relevantSessions} />
        </Section>
      )}

      {/* ---------- Upcoming (wide) + notifications (narrow) ---------- */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1.35fr) minmax(0, 1fr)" },
          gap: 3,
          mb: 3,
          alignItems: "start",
        }}
      >
        <Section
          title="Upcoming assignments"
          flush
          action={<SeeAll onClick={() => navigate("/assignments")} />}
        >
          {upcomingAssignments.length === 0 ? (
            <EmptyState
              compact
              icon={EventRoundedIcon}
              title="Nothing due soon"
              description="New assignments will show up here as they're set."
            />
          ) : (
            upcomingAssignments.map((a) => {
              const due = daysUntil(a.due_date);
              return (
                <ButtonBase
                  key={a.id}
                  onClick={() => navigate(`/courses/${a.course_id}`)}
                  sx={rowSx}
                >
                  <DateBlock date={a.due_date} />
                  <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography variant="subtitle2" noWrap sx={{ fontSize: "0.9063rem" }}>
                      {a.title}
                    </Typography>
                    <Typography variant="caption" noWrap sx={{ color: "text.secondary", display: "block" }}>
                      {new Date(a.due_date).toLocaleString([], {
                        weekday: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </Typography>
                  </Box>
                  <Chip
                    label={due.text}
                    size="small"
                    color={due.color === "default" ? undefined : due.color}
                  />
                </ButtonBase>
              );
            })
          )}
        </Section>

        <Section
          title="Recent notifications"
          flush
          action={<SeeAll onClick={() => navigate("/notifications")} />}
        >
          {recentNotifications.length === 0 ? (
            <EmptyState
              compact
              icon={InboxRoundedIcon}
              title="You're all caught up"
              description="Announcements, grades and replies land here."
            />
          ) : (
            recentNotifications.map((n) => {
              const Icon = NOTIF_ICON[n.type] || CampaignRoundedIcon;
              const unread = !n.is_read;
              return (
                <ButtonBase
                  key={n.id}
                  onClick={() =>
                    n.link
                      ? navigate(n.link)
                      : n.course_id && navigate(`/courses/${n.course_id}`)
                  }
                  sx={{ ...rowSx, alignItems: "flex-start", py: 1.5 }}
                >
                  <Box
                    sx={(t) => ({
                      width: 32,
                      height: 32,
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                      color: unread ? t.palette.primary.main : t.palette.text.disabled,
                      bgcolor: alpha(
                        unread ? t.palette.primary.main : t.palette.text.primary,
                        unread ? 0.1 : 0.05,
                      ),
                    })}
                  >
                    <Icon sx={{ fontSize: 16 }} />
                  </Box>
                  <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography
                      variant="body2"
                      sx={{
                        fontWeight: unread ? 600 : 400,
                        color: unread ? "text.primary" : "text.secondary",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                    >
                      {n.message}
                    </Typography>
                    <Typography sx={{ color: "text.disabled" }} variant="caption">
                      {relativeTime(n.created_at)}
                    </Typography>
                  </Box>
                  {unread && (
                    <Box
                      aria-label="Unread"
                      sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: "primary.main", mt: 0.9, flexShrink: 0 }}
                    />
                  )}
                </ButtonBase>
              );
            })
          )}
        </Section>
      </Box>

      {/* ---------- Featured courses ---------- */}
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mt: 5, mb: 2 }}>
        <Typography variant="h5" component="h2">
          {role === "student"
            ? "Continue learning"
            : role === "instructor"
              ? "Your courses"
              : "Recent courses"}
        </Typography>
        <SeeAll
          onClick={() =>
            navigate(
              role === "instructor" ? "/teaching" : role === "student" ? "/my-courses" : "/courses",
            )
          }
        />
      </Stack>
      {featuredCourses.length === 0 ? (
        <Box sx={{ border: "1px dashed", borderColor: "divider", borderRadius: 2.5 }}>
          <EmptyState
            icon={SchoolRoundedIcon}
            title={
              role === "student"
                ? "You're not enrolled in any courses yet"
                : role === "instructor"
                  ? "You haven't created any courses yet"
                  : "No courses in the system yet"
            }
            description={
              role === "instructor"
                ? "Create your first course to start adding materials and assignments."
                : "Browse the catalogue to find something to learn."
            }
            action={
              <Button
                variant="contained"
                component={RouterLink}
                to={role === "instructor" ? "/teaching" : "/courses"}
              >
                {role === "instructor" ? "Create a course" : "Browse courses"}
              </Button>
            }
          />
        </Box>
      ) : (
        <Box sx={cardGrid}>
          {featuredCourses.map((c) => (
            <CourseCard
              key={c.id}
              course={c}
              isEnrolled={role === "student" && myCourses.some((mc) => mc.id === c.id)}
              isOwner={role !== "student" && c.instructor_id === user?.id}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}
