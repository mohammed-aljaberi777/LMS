/**
 * LiveSessionList — renders a list of live sessions for a course.
 *
 * Each row shows: status badge (Upcoming / 🔴 Live Now / Ended), title,
 * scheduled time, provider, and a Join button (or disabled placeholder
 * if too early). Owners also get a delete button.
 */

import {
  Box,
  Button,
  Chip,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import VideocamRoundedIcon from "@mui/icons-material/VideocamRounded";

import {
  canJoinNow,
  providerLabel,
  sessionStatus,
} from "../api/liveSessions";

function StatusBadge({ status }) {
  if (status === "live") {
    return (
      <Chip
        size="small"
        color="error"
        icon={
          <Box
            sx={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              bgcolor: "#fff",
              ml: 0.75,
              animation: "lms-pulse 1.4s ease-in-out infinite",
              "@keyframes lms-pulse": {
                "0%, 100%": { opacity: 1, transform: "scale(1)" },
                "50%": { opacity: 0.4, transform: "scale(1.5)" },
              },
            }}
          />
        }
        label="LIVE NOW"
        sx={{ fontWeight: 700, letterSpacing: 0.5 }}
      />
    );
  }
  if (status === "upcoming") {
    return (
      <Chip
        size="small"
        color="info"
        variant="outlined"
        label="Upcoming"
        sx={{ fontWeight: 600 }}
      />
    );
  }
  return (
    <Chip
      size="small"
      label="Ended"
      sx={{ fontWeight: 500, opacity: 0.7 }}
    />
  );
}

function formatTimeRange(session) {
  const start = new Date(session.start_time);
  const end = new Date(start.getTime() + session.duration_minutes * 60_000);
  return `${start.toLocaleString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })} – ${end.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

export default function LiveSessionList({
  sessions,
  isOwner = false,
  onDelete,
  emptyMessage = "No live sessions scheduled yet.",
}) {
  if (!sessions || sessions.length === 0) {
    return (
      <Box sx={{ py: 3, textAlign: "center" }}>
        <VideocamRoundedIcon sx={{ fontSize: 40, color: "text.disabled" }} />
        <Typography color="text.secondary" sx={{ mt: 1 }}>
          {emptyMessage}
        </Typography>
      </Box>
    );
  }

  return (
    <Stack spacing={1.5}>
      {sessions.map((s) => {
        const status = sessionStatus(s);
        const joinable = canJoinNow(s) && status !== "ended";

        return (
          <Box
            key={s.id}
            sx={{
              p: 2,
              borderRadius: 2,
              border: 1,
              borderColor: status === "live" ? "error.main" : "divider",
              bgcolor: (t) =>
                status === "live"
                  ? t.palette.mode === "dark"
                    ? "rgba(248, 113, 113, 0.08)"
                    : "rgba(220, 38, 38, 0.04)"
                  : "transparent",
              opacity: status === "ended" ? 0.6 : 1,
            }}
          >
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={2}
              alignItems={{ xs: "flex-start", sm: "center" }}
              justifyContent="space-between"
            >
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
                  <StatusBadge status={status} />
                  <Chip
                    size="small"
                    variant="outlined"
                    label={providerLabel(s.meeting_provider)}
                    sx={{ height: 22 }}
                  />
                </Stack>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  {s.title}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {formatTimeRange(s)} · {s.duration_minutes} min
                </Typography>
                {s.description && (
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mt: 0.5, whiteSpace: "pre-wrap" }}
                  >
                    {s.description}
                  </Typography>
                )}
              </Box>

              <Stack direction="row" spacing={1} alignItems="center">
                {status === "ended" ? (
                  <Button size="small" disabled>
                    Ended
                  </Button>
                ) : joinable ? (
                  <Button
                    variant="contained"
                    size="small"
                    color={status === "live" ? "error" : "primary"}
                    endIcon={<OpenInNewRoundedIcon />}
                    component="a"
                    href={s.meeting_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {status === "live" ? "Join live" : "Join now"}
                  </Button>
                ) : (
                  <Tooltip title="Join opens 10 minutes before start">
                    <span>
                      <Button variant="outlined" size="small" disabled>
                        Join session
                      </Button>
                    </span>
                  </Tooltip>
                )}
                {isOwner && onDelete && (
                  <Tooltip title="Delete session">
                    <IconButton
                      size="small"
                      color="error"
                      onClick={() => onDelete(s)}
                    >
                      <DeleteOutlineRoundedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </Stack>
            </Stack>
          </Box>
        );
      })}
    </Stack>
  );
}
