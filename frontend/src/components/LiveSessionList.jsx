/**
 * LiveSessionList — renders a list of live sessions for a course.
 *
 * Each row shows: status badge (Upcoming / 🔴 Live Now / Ended), title,
 * scheduled time, and either
 *   - online:    provider + Join button (opens 10 minutes before the start)
 *   - in person: the location (no Join button)
 * Owners also get: copy link, new link (auto-generated rooms only), delete.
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
import PlaceRoundedIcon from "@mui/icons-material/PlaceRounded";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import AutorenewRoundedIcon from "@mui/icons-material/AutorenewRounded";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import MeetingRoomRoundedIcon from "@mui/icons-material/MeetingRoomRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import VideocamRoundedIcon from "@mui/icons-material/VideocamRounded";

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import FactCheckRoundedIcon from "@mui/icons-material/FactCheckRounded";
import AttendanceDialog from "./AttendanceDialog";
import {
  canJoinNow,
  getLiveSession,
  providerLabel,
  sessionStatus,
} from "../api/liveSessions";

/**
 * Students only receive the link from 10 minutes before the start (the server
 * hides it until then). If this page was loaded earlier, fetch it on click.
 * The tab is opened first (synchronously) so pop-up blockers don't block it.
 */
async function openSession(s) {
  if (s.meeting_url) {
    window.open(s.meeting_url, "_blank", "noopener,noreferrer");
    return;
  }
  const tab = window.open("about:blank", "_blank");
  try {
    const fresh = await getLiveSession(s.id);
    if (fresh.meeting_url && tab) tab.location.href = fresh.meeting_url;
    else tab?.close();
  } catch {
    tab?.close();
  }
}

// A weekly timetable creates ~28 classes: show what matters first —
// live now, then the next upcoming ones, then the most recent ended ones.
const VISIBLE = 5;
const RANK = { live: 0, upcoming: 1, ended: 2 };
function ordered(sessions) {
  return [...sessions].sort((a, b) => {
    const sa = sessionStatus(a), sb = sessionStatus(b);
    if (sa !== sb) return RANK[sa] - RANK[sb];
    const d = new Date(a.start_time) - new Date(b.start_time);
    return sa === "ended" ? -d : d;
  });
}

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
              bgcolor: "currentColor",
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
  onRegenerate,
  onReopen,
  onCopied,
  onEdit,
  emptyMessage = "No live sessions scheduled yet.",
}) {
  const navigate = useNavigate();
  const [attendanceFor, setAttendanceFor] = useState(null);
  const [showAll, setShowAll] = useState(false);
  // JaaS rooms open INSIDE the LMS (/live/:id) with a personal ticket; other providers open in a new tab.
  const join = (s) => (s.meeting_provider === "jaas" ? navigate(`/live/${s.id}`) : openSession(s));

  if (!sessions || sessions.length === 0) {
    return (
      <Box sx={{ py: 3, textAlign: "center" }}>
        <VideocamRoundedIcon sx={{ fontSize: 40, color: "text.disabled" }} />
        <Typography sx={{ color: "text.secondary", mt: 1 }}>
          {emptyMessage}
        </Typography>
      </Box>
    );
  }

  return (
    <Stack spacing={1.5}>
      {ordered(sessions).slice(0, showAll ? undefined : VISIBLE).map((s) => {
        const status = sessionStatus(s);
        const inPerson = s.mode === "in_person";
        // The teacher can open the room any time before the end (join early = be the host);
        // students only from 10 minutes before the start.
        const joinable = !inPerson && status !== "ended" && (isOwner || canJoinNow(s));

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
            <Stack sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between" }}
              direction={{ xs: "column", sm: "row" }}
              spacing={2}
            >
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
                  <StatusBadge status={status} />
                  {inPerson ? (
                    <Chip size="small" variant="outlined" icon={<MeetingRoomRoundedIcon />} label="In person" sx={{ height: 22 }} />
                  ) : (
                    <Chip
                      size="small"
                      variant="outlined"
                      label={providerLabel(s.meeting_provider)}
                      sx={{ height: 22 }}
                    />
                  )}
                </Stack>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  {s.title}
                </Typography>
                <Typography sx={{ color: "text.secondary" }} variant="body2">
                  {formatTimeRange(s)} · {s.duration_minutes} min
                </Typography>
                {inPerson && s.location && (
                  <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", mt: 0.25 }}>
                    <PlaceRoundedIcon sx={{ fontSize: 16, color: "primary.main" }} />
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{s.location}</Typography>
                  </Stack>
                )}
                {s.description && (
                  <Typography
                    variant="body2"
                    sx={{ color: "text.secondary", mt: 0.5, whiteSpace: "pre-wrap" }}
                  >
                    {s.description}
                  </Typography>
                )}
              </Box>

              <Stack sx={{ alignItems: "center" }} direction="row" spacing={1}>
                {inPerson ? null : status === "ended" ? (
                  <Button size="small" disabled>
                    Ended
                  </Button>
                ) : joinable ? (
                  <Button
                    variant="contained"
                    size="small"
                    color={status === "live" ? "error" : "primary"}
                    endIcon={s.meeting_provider === "jaas" ? <VideocamRoundedIcon /> : <OpenInNewRoundedIcon />}
                    onClick={() => join(s)}
                  >
                    {status === "live" ? "Join live" : isOwner && !canJoinNow(s) ? "Open room" : "Join now"}
                  </Button>
                ) : (
                  <Tooltip title={isOwner ? "Students can join from 10 minutes before the start — join early to host" : "The link appears 10 minutes before the start"}>
                    <span>
                      <Button variant="outlined" size="small" disabled>
                        Join session
                      </Button>
                    </span>
                  </Tooltip>
                )}
                {isOwner && !inPerson && status !== "upcoming" && (
                  <Tooltip title="Attendance">
                    <IconButton size="small" color="primary" onClick={() => setAttendanceFor(s)}>
                      <FactCheckRoundedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
                {isOwner && !inPerson && s.meeting_url && status !== "ended" && (
                  <Tooltip title={s.meeting_provider === "jaas" ? "Copy the class page link (students still need to log in)" : "Copy link"}>
                    <IconButton size="small" onClick={() => navigator.clipboard?.writeText(
                      s.meeting_provider === "jaas" ? `${window.location.origin}/live/${s.id}` : s.meeting_url).then(() => onCopied?.())}>
                      <ContentCopyRoundedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
                {isOwner && onReopen && s.ended_at &&
                  new Date(s.start_time).getTime() + s.duration_minutes * 60_000 > Date.now() && (
                  <Button size="small" variant="outlined" onClick={() => onReopen(s)}>Reopen</Button>
                )}
                {isOwner && onRegenerate && !inPerson && s.link_mode === "auto" && status !== "ended" && (
                  <Tooltip title="New link (the old one stops being shared)">
                    <IconButton size="small" onClick={() => onRegenerate(s)}>
                      <AutorenewRoundedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
                {isOwner && onEdit && status !== "ended" && (
                  <Tooltip title="Edit session">
                    <IconButton size="small" onClick={() => onEdit(s)}>
                      <EditRoundedIcon fontSize="small" />
                    </IconButton>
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
      {sessions.length > VISIBLE && (
        <Button size="small" onClick={() => setShowAll((v) => !v)} sx={{ alignSelf: "flex-start" }}>
          {showAll ? "Show fewer" : `Show all ${sessions.length} classes`}
        </Button>
      )}
      <AttendanceDialog session={attendanceFor} onClose={() => setAttendanceFor(null)} />
    </Stack>
  );
}
