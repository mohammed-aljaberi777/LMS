/**
 * HomePage — the public landing page.
 *
 * Signed-out visitors get Login / Register calls to action.
 * Signed-in visitors get a shortcut straight to their dashboard.
 */

import { Box, Button, Container, Paper, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { Link as RouterLink } from "react-router-dom";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";
import AssignmentTurnedInOutlinedIcon from "@mui/icons-material/AssignmentTurnedInOutlined";
import QuizOutlinedIcon from "@mui/icons-material/QuizOutlined";
import VideocamOutlinedIcon from "@mui/icons-material/VideocamOutlined";
import ForumOutlinedIcon from "@mui/icons-material/ForumOutlined";
import NotificationsNoneRoundedIcon from "@mui/icons-material/NotificationsNoneRounded";

import { useAuth } from "../auth/AuthContext";
import { FONT_DISPLAY } from "../theme";
import { Brand } from "../components/ui";

const FEATURES = [
  {
    Icon: MenuBookRoundedIcon,
    title: "Courses & materials",
    body: "Publish documents and video lessons. Students enrol and find everything in one tidy place.",
  },
  {
    Icon: AssignmentTurnedInOutlinedIcon,
    title: "Assignments",
    body: "Set due dates, collect submissions and return grades with written feedback.",
  },
  {
    Icon: QuizOutlinedIcon,
    title: "Quizzes",
    body: "Build timed quizzes, let students review their attempts and see results per class.",
  },
  {
    Icon: VideocamOutlinedIcon,
    title: "Live sessions",
    body: "Schedule a class, notify everyone enrolled, and join with a single click when it starts.",
  },
  {
    Icon: ForumOutlinedIcon,
    title: "Discussion",
    body: "A forum for every course, so questions get answered where the whole class can see.",
  },
  {
    Icon: NotificationsNoneRoundedIcon,
    title: "Notifications",
    body: "New material, grades, announcements and replies — nobody has to go looking.",
  },
];

/** A small, static illustration of the product — not live data. */
function ProductPreview() {
  const rows = [
    { day: "12", month: "Nov", title: "Essay draft", meta: "Modern History", chip: "Due tomorrow", tone: "warning" },
    { day: "15", month: "Nov", title: "Problem set 4", meta: "Linear Algebra", chip: "Due in 4d", tone: "default" },
    { day: "21", month: "Nov", title: "Lab report", meta: "Organic Chemistry", chip: "Due in 10d", tone: "default" },
  ];
  return (
    <Box aria-hidden sx={{ position: "relative", maxWidth: 460, mx: { xs: "auto", md: 0 }, ml: { md: "auto" } }}>
      <Paper
        sx={{
          p: 0,
          borderRadius: 4,
          overflow: "hidden",
          boxShadow: "0 30px 60px -20px rgba(30, 40, 34, 0.25), 0 2px 6px rgba(30,40,34,.06)",
          transform: { md: "rotate(-1.2deg)" },
        }}
      >
        <Stack
          direction="row"
          sx={{ justifyContent: "space-between", alignItems: "center", px: 3, py: 2, borderBottom: 1, borderColor: "divider" }}
        >
          <Typography variant="h6">Due soon</Typography>
          <Typography sx={{ color: "text.secondary" }} variant="caption">
            This week
          </Typography>
        </Stack>
        {rows.map((r, i) => (
          <Stack
            key={r.title}
            direction="row"
            spacing={2}
            sx={{ alignItems: "center", px: 3, py: 1.75, borderTop: i ? 1 : 0, borderColor: "divider" }}
          >
            <Box
              sx={{
                width: 42,
                py: 0.5,
                borderRadius: 2,
                textAlign: "center",
                border: 1,
                borderColor: "divider",
                bgcolor: "background.default",
                flexShrink: 0,
              }}
            >
              <Typography sx={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "text.secondary", lineHeight: 1.4 }}>
                {r.month}
              </Typography>
              <Typography sx={{ fontFamily: FONT_DISPLAY, fontSize: 18, lineHeight: 1.1 }}>{r.day}</Typography>
            </Box>
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography variant="subtitle2" noWrap>
                {r.title}
              </Typography>
              <Typography sx={{ color: "text.secondary" }} variant="caption" noWrap>
                {r.meta}
              </Typography>
            </Box>
            <Box
              sx={(t) => ({
                px: 1,
                py: 0.25,
                borderRadius: 1.5,
                fontSize: 11,
                fontWeight: 500,
                whiteSpace: "nowrap",
                color: r.tone === "warning" ? t.palette.warning.main : t.palette.text.secondary,
                bgcolor: alpha(
                  r.tone === "warning" ? t.palette.warning.main : t.palette.text.primary,
                  r.tone === "warning" ? 0.1 : 0.06,
                ),
              })}
            >
              {r.chip}
            </Box>
          </Stack>
        ))}
      </Paper>

      <Paper
        sx={{
          position: "absolute",
          right: { xs: 8, sm: -20 },
          bottom: -34,
          px: 2,
          py: 1.5,
          borderRadius: 3,
          display: "flex",
          alignItems: "center",
          gap: 1.5,
          boxShadow: "0 18px 40px -14px rgba(30, 40, 34, 0.3)",
          transform: { md: "rotate(1.5deg)" },
        }}
      >
        <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "error.main", boxShadow: (t) => `0 0 0 4px ${alpha(t.palette.error.main, 0.15)}` }} />
        <Box>
          <Typography variant="subtitle2" sx={{ lineHeight: 1.3 }}>
            Live now · Seminar 6
          </Typography>
          <Typography sx={{ color: "text.secondary" }} variant="caption">
            Join opens for enrolled students
          </Typography>
        </Box>
      </Paper>
    </Box>
  );
}

export default function HomePage() {
  const { user } = useAuth();

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default", overflowX: "hidden" }}>
      {/* ---------- Nav ---------- */}
      <Container maxWidth="lg">
        <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", height: 72 }}>
          <Brand />
          <Stack direction="row" spacing={1}>
            {user ? (
              <Button component={RouterLink} to="/home" variant="contained" endIcon={<ArrowForwardRoundedIcon />}>
                Dashboard
              </Button>
            ) : (
              <>
                <Button component={RouterLink} to="/login" color="inherit">
                  Log in
                </Button>
                <Button component={RouterLink} to="/register" variant="contained">
                  Get started
                </Button>
              </>
            )}
          </Stack>
        </Stack>
      </Container>

      {/* ---------- Hero ---------- */}
      <Container maxWidth="lg">
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", md: "1.1fr 0.9fr" },
            gap: { xs: 8, md: 6 },
            alignItems: "center",
            pt: { xs: 6, md: 11 },
            pb: { xs: 10, md: 14 },
          }}
        >
          <Box sx={{ animation: "lms-rise .5s cubic-bezier(0.2,0,0,1) both" }}>
            <Typography sx={{ color: "primary.main" }} variant="overline">
              Learning management, simplified
            </Typography>
            <Typography
              variant="h1"
              sx={{ mt: 1.5, fontSize: { xs: "2.6rem", sm: "3.5rem", md: "4.25rem" }, maxWidth: 620 }}
            >
              Teach, learn and keep track —{" "}
              <Box component="em" sx={{ color: "primary.main" }}>
                in one place.
              </Box>
            </Typography>
            <Typography
              sx={{ color: "text.secondary", mt: 3, fontSize: { xs: "1rem", md: "1.125rem" }, maxWidth: 500, lineHeight: 1.6 }}
            >
              Online LMS brings courses, assignments, quizzes, live sessions and class discussion
              together, for students and the people who teach them.
            </Typography>

            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: 4.5 }}>
              {user ? (
                <Button
                  component={RouterLink}
                  to="/home"
                  variant="contained"
                  size="large"
                  endIcon={<ArrowForwardRoundedIcon />}
                >
                  Go to your dashboard
                </Button>
              ) : (
                <>
                  <Button
                    component={RouterLink}
                    to="/register"
                    variant="contained"
                    size="large"
                    endIcon={<ArrowForwardRoundedIcon />}
                  >
                    Create a free account
                  </Button>
                  <Button component={RouterLink} to="/login" variant="outlined" size="large">
                    Log in
                  </Button>
                </>
              )}
            </Stack>
          </Box>

          <Box sx={{ animation: "lms-rise .6s .1s cubic-bezier(0.2,0,0,1) both" }}>
            <ProductPreview />
          </Box>
        </Box>
      </Container>

      {/* ---------- Features ---------- */}
      <Box sx={{ borderTop: 1, borderColor: "divider", bgcolor: "background.paper" }}>
        <Container maxWidth="lg" sx={{ py: { xs: 8, md: 12 } }}>
          <Typography variant="h3" component="h2" sx={{ maxWidth: 520, fontSize: { xs: "1.8rem", md: "2.25rem" } }}>
            What’s inside
          </Typography>
          <Typography sx={{ color: "text.secondary", mt: 1.5, maxWidth: 520 }}>
            Six tools that cover a course from the first lesson to the final grade.
          </Typography>

          <Box
            sx={{
              mt: { xs: 5, md: 7 },
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "1fr 1fr 1fr" },
              borderTop: 1,
              borderLeft: 1,
              borderColor: "divider",
            }}
          >
            {FEATURES.map(({ Icon, title, body }) => (
              <Box
                key={title}
                sx={{
                  p: { xs: 3, md: 4 },
                  borderRight: 1,
                  borderBottom: 1,
                  borderColor: "divider",
                  transition: "background-color .2s",
                  "&:hover": { bgcolor: "action.hover" },
                  "&:hover .feature-icon": { color: "primary.main" },
                }}
              >
                <Icon className="feature-icon" sx={{ fontSize: 24, color: "text.secondary", transition: "color .2s" }} />
                <Typography variant="h6" sx={{ mt: 2.5 }}>
                  {title}
                </Typography>
                <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.75 }}>
                  {body}
                </Typography>
              </Box>
            ))}
          </Box>
        </Container>
      </Box>

      {/* ---------- Footer ---------- */}
      <Box sx={{ borderTop: 1, borderColor: "divider" }}>
        <Container maxWidth="lg">
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between", py: 4 }}
          >
            <Brand size={24} />
            <Typography sx={{ color: "text.secondary" }} variant="caption">
              © {new Date().getFullYear()} Online LMS
            </Typography>
          </Stack>
        </Container>
      </Box>
    </Box>
  );
}
