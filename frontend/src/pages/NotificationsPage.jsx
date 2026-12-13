/**
 * NotificationsPage — list the current user's notifications.
 *
 * Features:
 *   - Different icon per notification type
 *   - Bold + colored background for unread items
 *   - Click an unread item to mark it read
 *   - "Mark all as read" button when there are any unread
 *   - Click navigates to the related course detail page
 *   - Relative timestamps ("2h ago")
 */

import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Divider,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Snackbar,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import DescriptionRoundedIcon from "@mui/icons-material/DescriptionRounded";
import AssignmentRoundedIcon from "@mui/icons-material/AssignmentRounded";
import CastForEducationRoundedIcon from "@mui/icons-material/CastForEducationRounded";
import CampaignRoundedIcon from "@mui/icons-material/CampaignRounded";
import NotificationsRoundedIcon from "@mui/icons-material/NotificationsRounded";
import DoneAllRoundedIcon from "@mui/icons-material/DoneAllRounded";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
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

import {
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../api/notifications";
import { PageSkeleton } from "../components/ui";

const TYPE_META = {
  new_material: {
    Icon: DescriptionRoundedIcon,
    color: "primary.main",
    label: "Material",
  },
  new_assignment: {
    Icon: AssignmentRoundedIcon,
    color: "warning.main",
    label: "Assignment",
  },
  new_lecture: {
    Icon: CastForEducationRoundedIcon,
    color: "secondary.main",
    label: "Lecture",
  },
  announcement: {
    Icon: CampaignRoundedIcon,
    color: "info.main",
    label: "Announcement",
  },
  grade_posted: {
    Icon: GradingRoundedIcon,
    color: "success.main",
    label: "Grade",
  },
  new_quiz: {
    Icon: QuizRoundedIcon,
    color: "secondary.main",
    label: "Quiz",
  },
  forum_thread: {
    Icon: ForumRoundedIcon,
    color: "primary.main",
    label: "Discussion",
  },
  forum_reply: {
    Icon: ChatBubbleRoundedIcon,
    color: "info.main",
    label: "Reply",
  },
  grade_published: {
    Icon: GradingRoundedIcon,
    color: "success.main",
    label: "Grade",
  },
  final_grades: {
    Icon: WorkspacePremiumRoundedIcon,
    color: "primary.main",
    label: "Final grade",
  },
  grade_corrected: {
    Icon: PublishedWithChangesRoundedIcon,
    color: "warning.main",
    label: "Grade update",
  },
  new_project: {
    Icon: AccountTreeRoundedIcon,
    color: "secondary.main",
    label: "Project",
  },
  session_reminder: {
    Icon: AlarmRoundedIcon,
    color: "error.main",
    label: "Reminder",
  },
  session_changed: {
    Icon: EventBusyRoundedIcon,
    color: "warning.main",
    label: "Schedule change",
  },
  attendance: {
    Icon: FactCheckRoundedIcon,
    color: "warning.main",
    label: "Attendance",
  },
};

function relativeTime(dateString) {
  const then = new Date(dateString).getTime();
  const diff = Date.now() - then;
  const minutes = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return new Date(dateString).toLocaleDateString();
}

export default function NotificationsPage() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [snack, setSnack] = useState(null);
  const [markingAll, setMarkingAll] = useState(false);

  useEffect(() => {
    listMyNotifications()
      .then(setNotifications)
      .catch((err) =>
        setError(err.response?.data?.detail || "Failed to load notifications."),
      )
      .finally(() => setLoading(false));
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications],
  );

  async function handleMarkOne(notification) {
    if (notification.is_read) return;
    try {
      const updated = await markNotificationRead(notification.id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === updated.id ? updated : n)),
      );
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Failed to mark as read.",
      });
    }
  }

  async function handleMarkAll() {
    setMarkingAll(true);
    try {
      const { marked_read } = await markAllNotificationsRead();
      setNotifications((prev) =>
        prev.map((n) => ({ ...n, is_read: true })),
      );
      setSnack({
        severity: "success",
        message: `Marked ${marked_read} notification${marked_read === 1 ? "" : "s"} as read.`,
      });
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Failed.",
      });
    } finally {
      setMarkingAll(false);
    }
  }

  function handleOpen(notification) {
    handleMarkOne(notification);
    // Prefer the exact page (e.g. a forum thread), fall back to the course.
    if (notification.link) {
      navigate(notification.link);
    } else if (notification.course_id) {
      navigate(`/courses/${notification.course_id}`);
    }
  }

  if (loading) {
    return (
      <PageSkeleton variant="list" />
    );
  }

  return (
    <Box>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", mb: 1 }}
      >
        <Typography variant="h4">Notifications</Typography>
        {unreadCount > 0 && (
          <Button
            startIcon={<DoneAllRoundedIcon />}
            onClick={handleMarkAll}
            disabled={markingAll}
          >
            Mark all as read
          </Button>
        )}
      </Stack>
      <Typography sx={{ color: "text.secondary", mb: 3 }}>
        {unreadCount > 0
          ? `${unreadCount} unread`
          : "You're all caught up."}
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {notifications.length === 0 ? (
        <Paper sx={{ p: { xs: 4, sm: 6 }, textAlign: "center" }}>
          <NotificationsRoundedIcon
            sx={{ fontSize: 56, color: "text.disabled" }}
          />
          <Typography variant="body1" sx={{ mt: 1 }}>
            No notifications yet.
          </Typography>
          <Typography sx={{ color: "text.secondary" }} variant="body2">
            You'll see new materials and announcements here.
          </Typography>
        </Paper>
      ) : (
        <Paper>
          <List disablePadding>
            {notifications.map((n, idx) => {
              const meta = TYPE_META[n.type] || TYPE_META.announcement;
              const { Icon } = meta;
              const isUnread = !n.is_read;
              return (
                <Box key={n.id}>
                  <ListItem
                    disablePadding
                    secondaryAction={
                      isUnread && (
                        <Tooltip title="Mark as read">
                          <IconButton
                            edge="end"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMarkOne(n);
                            }}
                          >
                            <CheckRoundedIcon />
                          </IconButton>
                        </Tooltip>
                      )
                    }
                  >
                    <ListItemButton
                      onClick={() => handleOpen(n)}
                      sx={{
                        py: 2,
                        bgcolor: isUnread ? "primary.50" : "transparent",
                        "&:hover": {
                          bgcolor: isUnread ? "primary.100" : "action.hover",
                        },
                      }}
                    >
                      <ListItemIcon>
                        <Icon sx={{ color: meta.color }} />
                      </ListItemIcon>
                      <ListItemText
                        primary={
                          <Typography sx={{ fontWeight: isUnread ? 600 : 400 }}
                            variant="body1"
                          >
                            {n.message}
                          </Typography>
                        }
                        secondary={
                          <Stack direction="row" spacing={1.5} sx={{ mt: 0.5 }}>
                            <Typography sx={{ color: "text.secondary" }}
                              component="span"
                              variant="caption"
                            >
                              {meta.label}
                            </Typography>
                            <Typography sx={{ color: "text.secondary" }}
                              component="span"
                              variant="caption"
                            >
                              · {relativeTime(n.created_at)}
                            </Typography>
                          </Stack>
                        }
                      />
                    </ListItemButton>
                  </ListItem>
                  {idx < notifications.length - 1 && <Divider />}
                </Box>
              );
            })}
          </List>
        </Paper>
      )}

      <Snackbar
        open={Boolean(snack)}
        autoHideDuration={3500}
        onClose={() => setSnack(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        {snack ? (
          <Alert severity={snack.severity} onClose={() => setSnack(null)}>
            {snack.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Box>
  );
}
