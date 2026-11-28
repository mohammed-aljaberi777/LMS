/**
 * AuthLayout — shared two-panel frame for the login and register pages.
 *
 * Left: the form (children). Right: a calm brand panel that describes what
 * the product actually does. The panel is hidden below the `md` breakpoint.
 */

import { Box, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { Link as RouterLink } from "react-router-dom";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";
import AssignmentTurnedInOutlinedIcon from "@mui/icons-material/AssignmentTurnedInOutlined";
import VideocamOutlinedIcon from "@mui/icons-material/VideocamOutlined";
import ForumOutlinedIcon from "@mui/icons-material/ForumOutlined";

import { FONT_DISPLAY } from "../theme";
import { Brand } from "./ui";

const POINTS = [
  { Icon: MenuBookRoundedIcon, text: "Course materials, documents and video in one place" },
  { Icon: AssignmentTurnedInOutlinedIcon, text: "Assignments and quizzes with grades and feedback" },
  { Icon: VideocamOutlinedIcon, text: "Scheduled live sessions with one-click join" },
  { Icon: ForumOutlinedIcon, text: "Course discussions that keep everyone in the loop" },
];

export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) minmax(0, 1fr)" },
        bgcolor: "background.default",
      }}
    >
      {/* ---------- Form column ---------- */}
      <Stack sx={{ px: { xs: 3, sm: 6 }, py: { xs: 3, sm: 4 }, minHeight: "100vh" }}>
        <Box component={RouterLink} to="/" sx={{ textDecoration: "none", alignSelf: "flex-start" }}>
          <Brand size={28} />
        </Box>

        <Box
          sx={{
            flexGrow: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            py: 5,
          }}
        >
          <Box sx={{ width: "100%", maxWidth: 380, animation: "lms-rise .45s cubic-bezier(0.2,0,0,1) both" }}>
            <Typography variant="h3" component="h1" sx={{ fontSize: { xs: "1.9rem", sm: "2.25rem" } }}>
              {title}
            </Typography>
            <Typography sx={{ color: "text.secondary", mt: 1, mb: 4 }}>
              {subtitle}
            </Typography>
            {children}
            {footer && (
              <Typography variant="body2" sx={{ color: "text.secondary", mt: 4 }}>
                {footer}
              </Typography>
            )}
          </Box>
        </Box>
      </Stack>

      {/* ---------- Brand panel ---------- */}
      <Box sx={{ display: { xs: "none", md: "block" }, p: 2 }}>
        <Stack
          sx={{ justifyContent: "space-between",
            height: "100%",
            minHeight: "calc(100vh - 32px)",
            borderRadius: 5,
            p: { md: 6, lg: 8 },
            color: "#EEF3EF",
            bgcolor: (t) => t.palette.surface.ink,
            position: "relative",
            overflow: "hidden",
            // Faint ruled lines, like the page of a notebook.
            backgroundImage: `repeating-linear-gradient(0deg, transparent 0 35px, ${alpha("#fff", 0.035)} 35px 36px)`,
          }}
        >
          <Typography variant="overline" sx={{ color: alpha("#EEF3EF", 0.6) }}>
            Learning, organised
          </Typography>

          <Box>
            <Typography
              sx={{
                fontFamily: FONT_DISPLAY,
                fontWeight: 400,
                fontSize: { md: "2.4rem", lg: "3rem" },
                lineHeight: 1.1,
                letterSpacing: "-0.025em",
                maxWidth: 460,
              }}
            >
              Everything a course needs,{" "}
              <Box component="em" sx={{ color: "#A9D8C4" }}>
                nothing it doesn’t.
              </Box>
            </Typography>

            <Stack spacing={2} sx={{ mt: 5, maxWidth: 420 }}>
              {POINTS.map(({ Icon, text }) => (
                <Stack sx={{ alignItems: "center" }} key={text} direction="row" spacing={1.75}>
                  <Box
                    sx={{
                      width: 34,
                      height: 34,
                      borderRadius: 2,
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                      bgcolor: alpha("#fff", 0.07),
                      border: `1px solid ${alpha("#fff", 0.1)}`,
                    }}
                  >
                    <Icon sx={{ fontSize: 17, color: "#A9D8C4" }} />
                  </Box>
                  <Typography variant="body2" sx={{ color: alpha("#EEF3EF", 0.82) }}>
                    {text}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </Box>

          <Typography variant="caption" sx={{ color: alpha("#EEF3EF", 0.45) }}>
            © {new Date().getFullYear()} Online LMS
          </Typography>
        </Stack>
      </Box>
    </Box>
  );
}
