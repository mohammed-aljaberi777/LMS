/**
 * ThreadPage — URL: /forum/threads/:threadId
 *
 * - Question at the top, replies below (flat), reply box at the bottom.
 * - Polls the server every 10s (pauses in background tabs), so new replies
 *   appear without a refresh. Your half-typed reply is never touched.
 * - Author: edit / delete own posts. Thread author or instructor: accept answer.
 * - Instructor: pin, lock, delete anything.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  Paper,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import PushPinRoundedIcon from "@mui/icons-material/PushPinRounded";
import PushPinOutlinedIcon from "@mui/icons-material/PushPinOutlined";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import LockOpenRoundedIcon from "@mui/icons-material/LockOpenRounded";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import CheckCircleOutlineRoundedIcon from "@mui/icons-material/CheckCircleOutlineRounded";
import SendRoundedIcon from "@mui/icons-material/SendRounded";
import FiberManualRecordRoundedIcon from "@mui/icons-material/FiberManualRecordRounded";

import {
  acceptReply,
  createReply,
  deleteReply,
  deleteThread,
  getThread,
  updateReply,
  updateThread,
} from "../api/forum";
import usePolling from "../hooks/usePolling";
import { initials, relativeTime } from "../utils/time";
import { BackLink, PageSkeleton } from "../components/ui";

function AuthorLine({ author, createdAt, editedAt }) {
  const instructor = author.is_course_instructor;
  return (
    <Stack sx={{ alignItems: "center" }} direction="row" spacing={1.25}>
      <Avatar sx={{ bgcolor: instructor ? "primary.main" : "grey.500", width: 36, height: 36, fontSize: 14 }}>
        {initials(author.name)}
      </Avatar>
      <Box>
        <Stack sx={{ alignItems: "center" }} direction="row" spacing={0.75}>
          <Typography sx={{ fontWeight: 600 }} variant="body2">
            {author.name}
          </Typography>
          {instructor && <Chip size="small" color="primary" label="Instructor" sx={{ height: 18, fontSize: 11 }} />}
        </Stack>
        <Typography sx={{ color: "text.secondary" }} variant="caption">
          {relativeTime(createdAt)}
          {editedAt && " · edited"}
        </Typography>
      </Box>
    </Stack>
  );
}

export default function ThreadPage() {
  const { threadId } = useParams();
  const navigate = useNavigate();

  const [thread, setThread] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [snack, setSnack] = useState(null);

  // Reply composer
  const [replyText, setReplyText] = useState("");
  const [posting, setPosting] = useState(false);

  // Inline editing
  const [editingThread, setEditingThread] = useState(false);
  const [threadDraft, setThreadDraft] = useState({ title: "", body: "" });
  const [editingReplyId, setEditingReplyId] = useState(null);
  const [replyDraft, setReplyDraft] = useState("");

  const lastReplyCount = useRef(null);
  const bottomRef = useRef(null);

  const toast = (severity, message) => setSnack({ severity, message });
  const errMsg = (err, fallback) => {
    const d = err.response?.data?.detail;
    return typeof d === "string" ? d : fallback;
  };

  const load = useCallback(
    async (silent = false) => {
      try {
        const t = await getThread(threadId);
        // Gentle heads-up when someone else replied while we were reading.
        if (silent && lastReplyCount.current != null && t.replies.length > lastReplyCount.current) {
          const n = t.replies.length - lastReplyCount.current;
          setSnack({ severity: "info", message: `${n} new repl${n === 1 ? "y" : "ies"}` });
        }
        lastReplyCount.current = t.replies.length;
        setThread(t);
        setError(null);
      } catch (err) {
        if (err.response?.status === 404) {
          setError("This discussion no longer exists.");
        } else if (!silent) {
          setError(errMsg(err, "Could not load this discussion."));
        }
      } finally {
        setLoading(false);
      }
    },
    [threadId],
  );

  useEffect(() => {
    setLoading(true);
    lastReplyCount.current = null;
    load(false);
  }, [load]);

  // Live updates: every 10s while the tab is visible; paused while editing
  // so an incoming refresh never overwrites what you're typing.
  usePolling(() => load(true), 10_000, !editingThread && editingReplyId == null);

  // ---------- thread actions ----------
  async function moderate(patch, message) {
    try {
      setThread(await updateThread(thread.id, patch));
      toast("success", message);
    } catch (err) {
      toast("error", errMsg(err, "Action failed."));
    }
  }

  function startEditThread() {
    setThreadDraft({ title: thread.title, body: thread.body });
    setEditingThread(true);
  }

  async function saveThreadEdit() {
    if (threadDraft.title.trim().length < 3 || !threadDraft.body.trim()) {
      toast("error", "Title (3+ characters) and details are required.");
      return;
    }
    try {
      setThread(await updateThread(thread.id, { title: threadDraft.title.trim(), body: threadDraft.body.trim() }));
      setEditingThread(false);
      toast("success", "Discussion updated.");
    } catch (err) {
      toast("error", errMsg(err, "Could not save changes."));
    }
  }

  async function handleDeleteThread() {
    if (!window.confirm("Delete this discussion and all its replies?")) return;
    try {
      await deleteThread(thread.id);
      navigate(`/courses/${thread.course_id}/forum`);
    } catch (err) {
      toast("error", errMsg(err, "Delete failed."));
    }
  }

  // ---------- reply actions ----------
  async function handlePostReply() {
    if (!replyText.trim()) return;
    setPosting(true);
    try {
      await createReply(thread.id, replyText.trim());
      setReplyText("");
      await load(false);
      lastReplyCount.current = null; // don't toast our own reply
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (err) {
      toast("error", errMsg(err, "Could not post your reply."));
    } finally {
      setPosting(false);
    }
  }

  async function saveReplyEdit(replyId) {
    if (!replyDraft.trim()) return;
    try {
      await updateReply(replyId, replyDraft.trim());
      setEditingReplyId(null);
      await load(false);
    } catch (err) {
      toast("error", errMsg(err, "Could not save your reply."));
    }
  }

  async function handleDeleteReply(replyId) {
    if (!window.confirm("Delete this reply?")) return;
    try {
      await deleteReply(replyId);
      await load(false);
      toast("success", "Reply deleted.");
    } catch (err) {
      toast("error", errMsg(err, "Delete failed."));
    }
  }

  async function toggleAccept(reply) {
    try {
      setThread(await acceptReply(thread.id, reply.is_accepted ? null : reply.id));
      toast("success", reply.is_accepted ? "Accepted answer cleared." : "Marked as the accepted answer.");
    } catch (err) {
      toast("error", errMsg(err, "Action failed."));
    }
  }

  // ---------- render ----------
  if (loading) {
    return (
      <PageSkeleton variant="detail" />
    );
  }

  if (error && !thread) {
    return (
      <Box>
        <BackLink onClick={() => navigate(-1)}>Back</BackLink>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  }

  const accepted = thread.replies.find((r) => r.is_accepted);

  return (
    <Box sx={{ maxWidth: 900, mx: "auto" }}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", mb: 2 }}>
        <Button startIcon={<ArrowBackRoundedIcon />} onClick={() => navigate(`/courses/${thread.course_id}/forum`)}>
          {thread.course_title ? `${thread.course_title} · Discussion` : "Back to discussion"}
        </Button>
        <Tooltip title="New replies appear automatically every 10 seconds">
          <Chip
            size="small"
            variant="outlined"
            icon={<FiberManualRecordRoundedIcon sx={{ fontSize: 12, color: "success.main !important" }} />}
            label="Live"
          />
        </Tooltip>
      </Stack>

      {error && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {/* ================= QUESTION ================= */}
      <Paper sx={{ p: 3.5 }}>
        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap", mb: 1 }}>
          {thread.is_pinned && <Chip size="small" color="warning" icon={<PushPinRoundedIcon />} label="Pinned" />}
          {thread.is_locked && <Chip size="small" icon={<LockRoundedIcon />} label="Locked" />}
          {thread.is_resolved && (
            <Chip
              size="small"
              color="success"
              icon={<CheckCircleRoundedIcon />}
              label="Resolved — jump to answer"
              onClick={() => document.getElementById(`reply-${accepted?.id}`)?.scrollIntoView({ behavior: "smooth" })}
            />
          )}
        </Stack>

        {editingThread ? (
          <Stack spacing={2} sx={{ mb: 2 }}>
            <TextField
              label="Title"
              value={threadDraft.title}
              onChange={(e) => setThreadDraft((d) => ({ ...d, title: e.target.value }))}
              slotProps={{ htmlInput: { maxLength: 150 } }}
              fullWidth
            />
            <TextField
              label="Details"
              value={threadDraft.body}
              onChange={(e) => setThreadDraft((d) => ({ ...d, body: e.target.value }))}
              multiline
              minRows={4}
              slotProps={{ htmlInput: { maxLength: 5000 } }}
              fullWidth
            />
            <Stack direction="row" spacing={1}>
              <Button variant="contained" onClick={saveThreadEdit}>
                Save
              </Button>
              <Button onClick={() => setEditingThread(false)}>Cancel</Button>
            </Stack>
          </Stack>
        ) : (
          <>
            <Typography variant="h5" sx={{ fontWeight: 700, mb: 2 }}>
              {thread.title}
            </Typography>
            <Typography sx={{ whiteSpace: "pre-wrap", mb: 2.5 }}>{thread.body}</Typography>
          </>
        )}

        <Stack sx={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }} direction="row" useFlexGap spacing={1}>
          <AuthorLine author={thread.author} createdAt={thread.created_at} editedAt={thread.edited_at} />
          <Stack direction="row" spacing={0.5}>
            {thread.can_moderate && (
              <>
                <Tooltip title={thread.is_pinned ? "Unpin" : "Pin to top"}>
                  <IconButton
                    onClick={() =>
                      moderate({ is_pinned: !thread.is_pinned }, thread.is_pinned ? "Unpinned." : "Pinned to the top.")
                    }
                  >
                    {thread.is_pinned ? <PushPinRoundedIcon color="warning" /> : <PushPinOutlinedIcon />}
                  </IconButton>
                </Tooltip>
                <Tooltip title={thread.is_locked ? "Unlock" : "Lock (no new replies)"}>
                  <IconButton
                    onClick={() =>
                      moderate({ is_locked: !thread.is_locked }, thread.is_locked ? "Unlocked." : "Locked.")
                    }
                  >
                    {thread.is_locked ? <LockOpenRoundedIcon /> : <LockRoundedIcon />}
                  </IconButton>
                </Tooltip>
              </>
            )}
            {thread.can_edit && !editingThread && (
              <Tooltip title="Edit">
                <IconButton onClick={startEditThread}>
                  <EditRoundedIcon />
                </IconButton>
              </Tooltip>
            )}
            {thread.can_delete && (
              <Tooltip title="Delete discussion">
                <IconButton color="error" onClick={handleDeleteThread}>
                  <DeleteOutlineRoundedIcon />
                </IconButton>
              </Tooltip>
            )}
          </Stack>
        </Stack>
      </Paper>

      {/* ================= REPLIES ================= */}
      <Typography variant="h6" sx={{ mt: 4, mb: 2 }}>
        {thread.replies.length} {thread.replies.length === 1 ? "Reply" : "Replies"}
      </Typography>

      <Stack spacing={1.5}>
        {thread.replies.map((r) => (
          <Paper
            key={r.id}
            id={`reply-${r.id}`}
            variant="outlined"
            sx={{
              p: 2.5,
              ...(r.is_accepted && {
                borderColor: "success.main",
                borderWidth: 2,
                bgcolor: "rgba(22,163,74,0.05)",
              }),
              ...(r.author.is_course_instructor &&
                !r.is_accepted && { borderLeft: 4, borderLeftColor: "primary.main" }),
            }}
          >
            {r.is_accepted && (
              <Chip
                size="small"
                color="success"
                icon={<CheckCircleRoundedIcon />}
                label="Accepted answer"
                sx={{ mb: 1.5 }}
              />
            )}

            {editingReplyId === r.id ? (
              <Stack spacing={1.5} sx={{ mb: 1.5 }}>
                <TextField
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  multiline
                  minRows={3}
                  fullWidth
                  autoFocus
                  slotProps={{ htmlInput: { maxLength: 5000 } }}
                />
                <Stack direction="row" spacing={1}>
                  <Button size="small" variant="contained" onClick={() => saveReplyEdit(r.id)}>
                    Save
                  </Button>
                  <Button size="small" onClick={() => setEditingReplyId(null)}>
                    Cancel
                  </Button>
                </Stack>
              </Stack>
            ) : (
              <Typography sx={{ whiteSpace: "pre-wrap", mb: 1.5 }}>{r.body}</Typography>
            )}

            <Stack sx={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }} direction="row" useFlexGap spacing={1}>
              <AuthorLine author={r.author} createdAt={r.created_at} editedAt={r.edited_at} />
              <Stack sx={{ alignItems: "center" }} direction="row" spacing={0.5}>
                {thread.can_accept && (
                  <Button
                    size="small"
                    color="success"
                    variant={r.is_accepted ? "contained" : "text"}
                    startIcon={r.is_accepted ? <CheckCircleRoundedIcon /> : <CheckCircleOutlineRoundedIcon />}
                    onClick={() => toggleAccept(r)}
                  >
                    {r.is_accepted ? "Accepted" : "Mark as answer"}
                  </Button>
                )}
                {r.can_edit && editingReplyId !== r.id && (
                  <Tooltip title="Edit">
                    <IconButton
                      size="small"
                      onClick={() => {
                        setReplyDraft(r.body);
                        setEditingReplyId(r.id);
                      }}
                    >
                      <EditRoundedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
                {r.can_delete && (
                  <Tooltip title="Delete">
                    <IconButton size="small" color="error" onClick={() => handleDeleteReply(r.id)}>
                      <DeleteOutlineRoundedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </Stack>
            </Stack>
          </Paper>
        ))}

        {thread.replies.length === 0 && (
          <Typography sx={{ color: "text.secondary", py: 2 }}>
            No replies yet. Be the first to help!
          </Typography>
        )}
      </Stack>

      {/* ================= COMPOSER ================= */}
      <Divider sx={{ my: 3 }} ref={bottomRef} />
      {thread.can_reply ? (
        <Paper variant="outlined" sx={{ p: 2.5, mb: 4 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1.5 }}>
            Your reply
            {thread.is_locked && (
              <Typography component="span" variant="caption" sx={{ color: "text.secondary", ml: 1 }}>
                (locked — only instructors can reply)
              </Typography>
            )}
          </Typography>
          <TextField
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) handlePostReply();
            }}
            multiline
            minRows={3}
            fullWidth
            placeholder="Write a helpful reply…"
            slotProps={{ htmlInput: { maxLength: 5000 } }}
          />
          <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", mt: 1.5 }}>
            <Typography sx={{ color: "text.secondary" }} variant="caption">
              Ctrl + Enter to send
            </Typography>
            <Button
              variant="contained"
              endIcon={posting ? null : <SendRoundedIcon />}
              onClick={handlePostReply}
              disabled={posting || !replyText.trim()}
            >
              {posting ? <CircularProgress size={20} color="inherit" /> : "Post reply"}
            </Button>
          </Stack>
        </Paper>
      ) : (
        <Alert severity="info" icon={<LockRoundedIcon />} sx={{ mb: 4 }}>
          This discussion is locked by the instructor. No new replies can be added.
        </Alert>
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
