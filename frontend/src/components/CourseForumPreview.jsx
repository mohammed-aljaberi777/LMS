/**
 * CourseForumPreview — "Discussion" block on the course detail page.
 * Shows the latest few threads + links to the full forum.
 *
 * Props: courseId, canView
 */

import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Box,
  Button,
  CircularProgress,
  Divider,
  List,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import ForumRoundedIcon from "@mui/icons-material/ForumRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";

import { createThread, listThreads } from "../api/forum";
import usePolling from "../hooks/usePolling";
import NewThreadDialog from "./NewThreadDialog";
import ThreadListItem from "./ThreadListItem";

const PREVIEW_COUNT = 4;

export default function CourseForumPreview({ courseId, canView }) {
  const navigate = useNavigate();
  const [threads, setThreads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);

  const load = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    try {
      setThreads(await listThreads(courseId, { limit: PREVIEW_COUNT }));
    } catch {
      /* keep what we have */
    } finally {
      setLoading(false);
    }
  }, [courseId, canView]);

  useEffect(() => {
    load();
  }, [load]);

  usePolling(load, 30_000, canView);

  async function handleCreate(payload) {
    const created = await createThread(courseId, payload);
    navigate(`/forum/threads/${created.id}`);
  }

  return (
    <Paper sx={{ p: { xs: 2.5, sm: 4 }, mt: 3 }}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={2}
        sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between", mb: 2 }}
      >
        <Stack sx={{ alignItems: "center" }} direction="row" spacing={1}>
          <ForumRoundedIcon color="primary" />
          <Typography variant="h5">Discussion</Typography>
        </Stack>
        {canView && (
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" startIcon={<AddRoundedIcon />} onClick={() => setDialogOpen(true)}>
              New discussion
            </Button>
            <Button endIcon={<ArrowForwardRoundedIcon />} onClick={() => navigate(`/courses/${courseId}/forum`)}>
              View all
            </Button>
          </Stack>
        )}
      </Stack>
      <Divider />

      {!canView ? (
        <Box sx={{ py: 3, textAlign: "center" }}>
          <Typography sx={{ color: "text.secondary" }}>Enrol in this course to join the discussion.</Typography>
        </Box>
      ) : loading ? (
        <Box sx={{ py: 3, textAlign: "center" }}>
          <CircularProgress size={28} />
        </Box>
      ) : threads.length === 0 ? (
        <Box sx={{ py: 3, textAlign: "center" }}>
          <ForumRoundedIcon sx={{ fontSize: 40, color: "text.disabled" }} />
          <Typography sx={{ color: "text.secondary", mt: 1 }}>
            No discussions yet — be the first to ask a question.
          </Typography>
        </Box>
      ) : (
        <List disablePadding>
          {threads.map((t, i) => (
            <ThreadListItem key={t.id} thread={t} divider={i < threads.length - 1} />
          ))}
        </List>
      )}

      <NewThreadDialog open={dialogOpen} onClose={() => setDialogOpen(false)} onCreate={handleCreate} />
    </Paper>
  );
}
