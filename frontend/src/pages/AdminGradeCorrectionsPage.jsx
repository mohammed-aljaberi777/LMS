/**
 * AdminGradeCorrectionsPage — URL: /admin/grade-corrections (admin)
 *
 * Courses whose final grades are published (and locked for the teacher).
 * Open one to correct a student's result or finalise an Incomplete (I).
 */

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  Box,
  Chip,
  InputAdornment,
  List,
  ListItemButton,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import FactCheckRoundedIcon from "@mui/icons-material/FactCheckRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import HistoryRoundedIcon from "@mui/icons-material/HistoryRounded";

import { apiError, listPublishedGradebooks, listRecentCorrections } from "../api/gradebooks";
import { EmptyState, PageHeader, PageSkeleton, Section } from "../components/ui";

export default function AdminGradeCorrectionsPage() {
  const navigate = useNavigate();
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState("");
  const [recent, setRecent] = useState([]);

  useEffect(() => {
    listPublishedGradebooks()
      .then(setBooks)
      .catch((err) => setError(apiError(err, "Could not load published gradebooks.")))
      .finally(() => setLoading(false));
    listRecentCorrections(20).then(setRecent).catch(() => {});
  }, []);

  if (loading) return <PageSkeleton variant="list" />;

  const q = search.trim().toLowerCase();
  const visible = q
    ? books.filter((b) => b.course_title.toLowerCase().includes(q) || (b.instructor_name || "").toLowerCase().includes(q))
    : books;
  const totalIncomplete = books.reduce((s, b) => s + b.incomplete_count, 0);

  return (
    <Box sx={{ maxWidth: 960 }}>
      <PageHeader
        eyebrow="Admin · Grades"
        title="Grade corrections"
        description="Published results are locked for instructors. Correct a result here, or finalise students marked Incomplete (I). Every change needs a reason and is recorded."
      />

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {totalIncomplete > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {totalIncomplete} student{totalIncomplete > 1 ? "s are" : " is"} waiting for an Incomplete (I) to be finalised.
        </Alert>
      )}

      {books.length === 0 && !error ? (
        <Paper variant="outlined">
          <EmptyState
            icon={FactCheckRoundedIcon}
            title="No published grades yet"
            description="Courses appear here after their instructor publishes final grades."
          />
        </Paper>
      ) : (
        <>
          <TextField
            size="small"
            placeholder="Search course or instructor…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ mb: 2, width: 320, maxWidth: "100%" }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchRoundedIcon fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Paper variant="outlined">
            <List disablePadding>
              {visible.map((b, i) => (
                <ListItemButton
                  key={b.course_id}
                  divider={i < visible.length - 1}
                  onClick={() => navigate(`/admin/grade-corrections/${b.course_id}`)}
                  sx={{ py: 1.75, gap: 2 }}
                >
                  <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600 }}>{b.course_title}</Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>
                      {b.instructor_name || "—"} · {b.student_count} students · published{" "}
                      {b.published_at ? new Date(b.published_at).toLocaleDateString() : ""}
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                    {b.incomplete_count > 0 && (
                      <Chip size="small" color="warning" label={`${b.incomplete_count} × I`} sx={{ fontWeight: 700 }} />
                    )}
                    <ChevronRightRoundedIcon sx={{ color: "text.disabled" }} />
                  </Stack>
                </ListItemButton>
              ))}
              {visible.length === 0 && (
                <Typography sx={{ p: 3, color: "text.secondary", textAlign: "center" }}>No course matches "{search}".</Typography>
              )}
            </List>
          </Paper>
        </>
      )}

      {/* ---------- recent corrections ---------- */}
      {recent.length > 0 && (
        <Section title="Recent corrections" icon={<HistoryRoundedIcon color="primary" />} flush sx={{ mt: 3 }}>
          <List disablePadding>
            {recent.map((e, i) => (
              <ListItemButton
                key={i}
                divider={i < recent.length - 1}
                onClick={() => navigate(`/admin/grade-corrections/${e.course_id}`)}
                sx={{ py: 1.25, display: "block" }}
              >
                <Stack direction="row" spacing={1} sx={{ alignItems: "baseline", flexWrap: "wrap", gap: 0.5 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{e.student_name}</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {e.course_title} · {e.item ?? (e.action === "incomplete_resolved" ? "Incomplete finalised" : "Final result")}
                  </Typography>
                  <Typography variant="body2" sx={{ ml: "auto !important", fontWeight: 600 }}>
                    {e.old_value ?? "empty"} → {e.new_value ?? "empty"}
                  </Typography>
                </Stack>
                <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>
                  {new Date(e.changed_at).toLocaleString()} · {e.actor_name}{e.reason ? ` · "${e.reason}"` : ""}
                </Typography>
              </ListItemButton>
            ))}
          </List>
        </Section>
      )}
    </Box>
  );
}
