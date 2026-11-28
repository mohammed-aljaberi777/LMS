/**
 * CourseForumPage — URL: /courses/:courseId/forum
 *
 * Full discussion list with search + filters. Auto-refreshes every 15s.
 */

import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  InputAdornment,
  List,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import ForumRoundedIcon from "@mui/icons-material/ForumRounded";

import { getCourse } from "../api/courses";
import { createThread, listThreads } from "../api/forum";
import usePolling from "../hooks/usePolling";
import NewThreadDialog from "../components/NewThreadDialog";
import ThreadListItem from "../components/ThreadListItem";
import { BackLink } from "../components/ui";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "unresolved", label: "Unresolved" },
  { value: "pinned", label: "Pinned" },
  { value: "mine", label: "My posts" },
];

export default function CourseForumPage() {
  const { courseId } = useParams();
  const navigate = useNavigate();

  const [course, setCourse] = useState(null);
  const [threads, setThreads] = useState([]);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => {
    getCourse(courseId).then(setCourse).catch(() => {});
  }, [courseId]);

  // Debounce the search box.
  useEffect(() => {
    const id = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    try {
      setThreads(await listThreads(courseId, { search: debounced, filter }));
      setError(null);
    } catch (err) {
      const d = err.response?.data?.detail;
      setError(typeof d === "string" ? d : "Could not load discussions.");
    } finally {
      setLoading(false);
    }
  }, [courseId, debounced, filter]);

  useEffect(() => {
    load();
  }, [load]);

  usePolling(load, 15_000);

  async function handleCreate(payload) {
    const created = await createThread(courseId, payload);
    navigate(`/forum/threads/${created.id}`);
  }

  return (
    <Box>
      <BackLink onClick={() => navigate(`/courses/${courseId}`)}>Back to course</BackLink>

      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1}
        sx={{ justifyContent: "space-between", alignItems: { xs: "flex-start", sm: "center" }, mb: 1 }}
      >
        <Stack sx={{ alignItems: "center" }} direction="row" spacing={1}>
          <ForumRoundedIcon color="primary" fontSize="large" />
          <Typography variant="h4">Discussion</Typography>
        </Stack>
        <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setDialogOpen(true)}>
          New discussion
        </Button>
      </Stack>
      <Typography sx={{ color: "text.secondary", mb: 3 }}>
        {course ? course.title : "Course"} · ask questions, help classmates, and talk to your instructor.
      </Typography>

      <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ alignItems: { md: "center" }, mb: 2 }}>
        <TextField
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search discussions…"
          size="small"
          sx={{ maxWidth: 420, width: "100%" }}
          slotProps={{ input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchRoundedIcon color="action" />
              </InputAdornment>
            ),
          } }}
        />
        <Stack sx={{ flexWrap: "wrap" }} direction="row" spacing={1} useFlexGap>
          {FILTERS.map((f) => (
            <Chip
              key={f.value}
              label={f.label}
              color={filter === f.value ? "primary" : "default"}
              variant={filter === f.value ? "filled" : "outlined"}
              onClick={() => setFilter(f.value)}
            />
          ))}
        </Stack>
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", mt: 6 }}>
          <CircularProgress />
        </Box>
      ) : threads.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 6, textAlign: "center" }}>
          <ForumRoundedIcon sx={{ fontSize: 48, color: "text.disabled" }} />
          <Typography sx={{ mt: 1 }}>
            {debounced || filter !== "all" ? "No discussions match your filters." : "No discussions yet."}
          </Typography>
          <Typography sx={{ color: "text.secondary" }} variant="body2">
            Start one with “New discussion”.
          </Typography>
        </Paper>
      ) : (
        <Paper variant="outlined">
          <List disablePadding>
            {threads.map((t, i) => (
              <ThreadListItem key={t.id} thread={t} divider={i < threads.length - 1} />
            ))}
          </List>
        </Paper>
      )}

      <NewThreadDialog open={dialogOpen} onClose={() => setDialogOpen(false)} onCreate={handleCreate} />
    </Box>
  );
}
