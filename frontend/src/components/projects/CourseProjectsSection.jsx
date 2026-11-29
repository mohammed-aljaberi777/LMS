/**
 * CourseProjectsSection — the "Projects" block on the course detail page.
 *
 * Props: courseId, isOwner, canView
 */

import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Box, Button, Chip, CircularProgress, Divider, List, ListItemButton, Paper, Stack, Typography } from "@mui/material";
import AccountTreeRoundedIcon from "@mui/icons-material/AccountTreeRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import EventRoundedIcon from "@mui/icons-material/EventRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";

import { createProject, listCourseProjects, relativeDue, teamLabel } from "../../api/projects";
import ProjectFormDialog from "./ProjectFormDialog";

function nextMilestone(p) {
  const now = Date.now();
  return p.milestones.find((m) => new Date(m.due_date).getTime() > now) || null;
}

export default function CourseProjectsSection({ courseId, isOwner, canView }) {
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(async () => {
    if (!canView) return setLoading(false);
    try {
      setProjects(await listCourseProjects(courseId));
    } catch {
      /* keep what we have */
    } finally {
      setLoading(false);
    }
  }, [courseId, canView]);

  useEffect(() => {
    load();
  }, [load]);

  // Hide the whole block for students when there's nothing to show.
  if (!isOwner && !loading && projects.length === 0) return null;

  return (
    <Paper sx={{ p: 4, mt: 3 }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between", mb: 2 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <AccountTreeRoundedIcon color="primary" />
          <Typography variant="h5">Projects</Typography>
        </Stack>
        {isOwner && (
          <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setFormOpen(true)}>
            New project
          </Button>
        )}
      </Stack>
      <Divider />

      {loading ? (
        <Box sx={{ py: 3, textAlign: "center" }}><CircularProgress size={28} /></Box>
      ) : projects.length === 0 ? (
        <Box sx={{ py: 3, textAlign: "center" }}>
          <AccountTreeRoundedIcon sx={{ fontSize: 40, color: "text.disabled" }} />
          <Typography sx={{ color: "text.secondary", mt: 1 }}>
            No projects yet — create one with milestones, teams and an optional topic race.
          </Typography>
        </Box>
      ) : (
        <List disablePadding>
          {projects.map((p, i) => {
            const next = nextMilestone(p);
            return (
              <ListItemButton key={p.id} divider={i < projects.length - 1} onClick={() => navigate(`/projects/${p.id}`)} sx={{ py: 2, gap: 2 }}>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", gap: 0.75 }}>
                    <Typography sx={{ fontWeight: 600 }}>{p.title}</Typography>
                    {!p.is_published && <Chip size="small" label="Draft" color="warning" />}
                    <Chip size="small" variant="outlined" label={teamLabel(p)} />
                    {p.topics_enabled && <Chip size="small" variant="outlined" color="secondary" label="Topic race" />}
                  </Stack>
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", mt: 0.5, color: "text.secondary" }}>
                    <EventRoundedIcon sx={{ fontSize: 15 }} />
                    <Typography variant="caption">
                      {next
                        ? `Next: ${next.title} · due ${new Date(next.due_date).toLocaleDateString()} (${relativeDue(next.due_date)})`
                        : `All ${p.milestones.length} milestones are past their due date`}
                    </Typography>
                  </Stack>
                </Box>
                <ChevronRightRoundedIcon sx={{ color: "text.disabled" }} />
              </ListItemButton>
            );
          })}
        </List>
      )}

      <ProjectFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        project={null}
        onSubmit={async (payload) => {
          const created = await createProject(courseId, payload);
          navigate(`/projects/${created.id}`);
        }}
      />
    </Paper>
  );
}
