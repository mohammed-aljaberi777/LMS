/**
 * ThreadListItem — one discussion row (used on the forum page and course preview).
 */

import { Avatar, Box, Chip, ListItemButton, Stack, Typography } from "@mui/material";
import PushPinRoundedIcon from "@mui/icons-material/PushPinRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ChatBubbleOutlineRoundedIcon from "@mui/icons-material/ChatBubbleOutlineRounded";
import { useNavigate } from "react-router-dom";

import { initials, relativeTime } from "../utils/time";

export default function ThreadListItem({ thread, divider = true }) {
  const navigate = useNavigate();
  const instructor = thread.author.is_course_instructor;

  return (
    <ListItemButton
      divider={divider}
      onClick={() => navigate(`/forum/threads/${thread.id}`)}
      sx={{
        py: 1.75,
        alignItems: "flex-start",
        gap: 2,
        ...(thread.is_pinned && { bgcolor: "action.hover" }),
      }}
    >
      <Avatar sx={{ bgcolor: instructor ? "primary.main" : "grey.500", width: 40, height: 40, mt: 0.25 }}>
        {initials(thread.author.name)}
      </Avatar>

      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Stack sx={{ alignItems: "center", flexWrap: "wrap" }} direction="row" spacing={0.75} useFlexGap>
          {thread.is_pinned && <PushPinRoundedIcon fontSize="small" color="warning" />}
          {thread.is_locked && <LockRoundedIcon fontSize="small" color="disabled" />}
          <Typography sx={{ fontWeight: 600, mr: 0.5 }}>
            {thread.title}
          </Typography>
          {thread.is_resolved && (
            <Chip size="small" color="success" icon={<CheckCircleRoundedIcon />} label="Resolved" />
          )}
        </Stack>

        <Typography
          variant="body2"
          sx={{ color: "text.secondary",
            mt: 0.25,
            display: "-webkit-box",
            WebkitLineClamp: 1,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {thread.body}
        </Typography>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", mt: 0.75 }} useFlexGap>
          <Typography sx={{ fontWeight: 600 }} variant="caption">
            {thread.author.name}
          </Typography>
          {instructor && <Chip size="small" color="primary" label="Instructor" sx={{ height: 18, fontSize: 11 }} />}
          <Typography sx={{ color: "text.secondary" }} variant="caption">
            · active {relativeTime(thread.last_activity_at)}
          </Typography>
        </Stack>
      </Box>

      <Stack sx={{ alignItems: "center", minWidth: 44, color: "text.secondary" }}>
        <ChatBubbleOutlineRoundedIcon fontSize="small" />
        <Typography sx={{ fontWeight: 600 }} variant="caption">
          {thread.reply_count}
        </Typography>
      </Stack>
    </ListItemButton>
  );
}
