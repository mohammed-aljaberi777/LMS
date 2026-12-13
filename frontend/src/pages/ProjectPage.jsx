/**
 * ProjectPage — URL: /projects/:projectId
 *
 * Tabs grow step by step:
 *   A1: Overview (description, how teams work, milestone timeline)
 *   A2: Team · A3: Topics · A4/A5: Submissions
 */

import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Snackbar,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import PublishRoundedIcon from "@mui/icons-material/PublishRounded";
import UnpublishedRoundedIcon from "@mui/icons-material/UnpublishedRounded";
import DashboardRoundedIcon from "@mui/icons-material/DashboardRounded";
import GroupsRoundedIcon from "@mui/icons-material/GroupsRounded";
import LockClockRoundedIcon from "@mui/icons-material/LockClockRounded";
import EmojiEventsRoundedIcon from "@mui/icons-material/EmojiEventsRounded";
import FlagRoundedIcon from "@mui/icons-material/FlagRounded";

import { apiError } from "../api/gradebooks";
import {
  FORMATION_LABEL,
  deleteProject,
  getProject,
  relativeDue,
  setRubric,
  teamLabel,
  updateProject,
} from "../api/projects";
import { BackLink, PageHeader, PageSkeleton, Section } from "../components/ui";
import ProjectFormDialog from "../components/projects/ProjectFormDialog";
import RubricTable from "../components/projects/RubricTable";
import RubricEditorDialog from "../components/projects/RubricEditorDialog";
import RuleRoundedIcon from "@mui/icons-material/RuleRounded";
import Collapse from "@mui/material/Collapse";
import TeamTab from "../components/projects/TeamTab";
import TopicsTab from "../components/projects/TopicsTab";
import SubmissionsTab from "../components/projects/SubmissionsTab";
import PeerReviewTab from "../components/projects/PeerReviewTab";
import RateReviewRoundedIcon from "@mui/icons-material/RateReviewRounded";
import AssignmentTurnedInRoundedIcon from "@mui/icons-material/AssignmentTurnedInRounded";

const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

/** Payload for PATCH from an existing project (used by publish / unpublish). */
const toPayload = (p, patch = {}) => ({
  title: p.title,
  description: p.description,
  team_min: p.team_min,
  team_max: p.team_max,
  formation: p.formation,
  teams_lock_at: p.teams_lock_at,
  topics_enabled: p.topics_enabled,
  topics_open_at: p.topics_open_at,
  milestones: p.milestones.map((m) => ({ id: m.id, title: m.title, description: m.description, due_date: m.due_date, max_points: m.max_points })),
  is_published: p.is_published,
  ...patch,
});

function InfoTile({ icon, label, value, hint }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, flex: "1 1 200px" }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", color: "text.secondary", mb: 0.5 }}>
        {icon}
        <Typography variant="caption">{label}</Typography>
      </Stack>
      <Typography sx={{ fontWeight: 600 }}>{value}</Typography>
      {hint && <Typography variant="caption" sx={{ color: "text.secondary" }}>{hint}</Typography>}
    </Paper>
  );
}

function Timeline({ milestones, canManage, onEditRubric }) {
  const [openRubric, setOpenRubric] = useState(null);
  const now = Date.now();
  const nextIdx = milestones.findIndex((m) => new Date(m.due_date).getTime() > now);
  return (
    <Box sx={{ position: "relative", pl: 4 }}>
      <Box sx={{ position: "absolute", left: 11, top: 8, bottom: 8, width: 2, bgcolor: "divider" }} />
      <Stack spacing={2.5}>
        {milestones.map((m, i) => {
          const past = new Date(m.due_date).getTime() <= now;
          const isNext = i === nextIdx;
          return (
            <Box key={m.id} sx={{ position: "relative" }}>
              <Box
                sx={(t) => ({
                  position: "absolute", left: -32, top: 2, width: 24, height: 24, borderRadius: "50%",
                  display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700,
                  bgcolor: isNext ? "primary.main" : past ? alpha(t.palette.text.primary, 0.12) : "background.paper",
                  color: isNext ? "primary.contrastText" : "text.secondary",
                  border: 2, borderColor: isNext ? "primary.main" : "divider",
                })}
              >
                {i + 1}
              </Box>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ justifyContent: "space-between", alignItems: { sm: "baseline" } }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                  <Typography sx={{ fontWeight: 600 }}>{m.title}</Typography>
                  {isNext && <Chip size="small" color="primary" label="Next" />}
                </Stack>
                <Typography variant="body2" sx={{ color: past ? "text.disabled" : "text.secondary" }}>
                  {new Date(m.due_date).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · {relativeDue(m.due_date)} · {fmt(m.max_points)} pts
                </Typography>
              </Stack>
              {m.description && (
                <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5, whiteSpace: "pre-wrap" }}>{m.description}</Typography>
              )}
              <Stack direction="row" spacing={1} sx={{ mt: 0.75 }}>
                {m.rubric?.length > 0 && (
                  <Button size="small" startIcon={<RuleRoundedIcon />} onClick={() => setOpenRubric(openRubric === m.id ? null : m.id)}>
                    {openRubric === m.id ? "Hide rubric" : `View rubric (${m.rubric.length} criteria)`}
                  </Button>
                )}
                {canManage && (
                  <Button size="small" variant="text" onClick={() => onEditRubric(m)}>{m.rubric?.length ? "Edit rubric" : "+ Add rubric"}</Button>
                )}
              </Stack>
              <Collapse in={openRubric === m.id} unmountOnExit>
                <Box sx={{ mt: 1.5 }}><RubricTable rubric={m.rubric} /></Box>
              </Collapse>
            </Box>
          );
        })}
      </Stack>
    </Box>
  );
}

export default function ProjectPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("overview");
  const [editOpen, setEditOpen] = useState(false);
  const [rubricFor, setRubricFor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [snack, setSnack] = useState(null);

  const load = useCallback(async () => {
    try {
      setProject(await getProject(projectId));
      setError(null);
    } catch (err) {
      setError(apiError(err, "Could not load this project."));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  async function togglePublish() {
    setBusy(true);
    try {
      const next = !project.is_published;
      setProject(await updateProject(project.id, toPayload(project, { is_published: next })));
      setSnack({ severity: "success", message: next ? "Published — students can see it now." : "Back to draft — hidden from students." });
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Action failed.") });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Move "${project.title}" to Deleted items? Teams, topics and submissions are kept — you can restore everything from Deleted items.`)) return;
    try {
      await deleteProject(project.id);
      navigate(`/courses/${project.course_id}`);
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Delete failed.") });
    }
  }

  if (loading) return <PageSkeleton variant="detail" />;
  if (error)
    return (
      <Box>
        <BackLink onClick={() => navigate(-1)}>Back</BackLink>
        <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>
      </Box>
    );

  const p = project;
  const totalPoints = p.milestones.reduce((s, m) => s + m.max_points, 0);

  return (
    <Box>
      <BackLink onClick={() => navigate(`/courses/${p.course_id}`)}>{p.course_title}</BackLink>
      <PageHeader
        eyebrow="Project"
        title={p.title}
        sx={{ mt: 2, mb: 1.5 }}
        actions={
          p.can_manage && (
            <>
              <Button startIcon={<EditRoundedIcon />} onClick={() => setEditOpen(true)}>Edit</Button>
              <Button
                variant={p.is_published ? "outlined" : "contained"}
                startIcon={p.is_published ? <UnpublishedRoundedIcon /> : <PublishRoundedIcon />}
                disabled={busy}
                onClick={togglePublish}
              >
                {p.is_published ? "Unpublish" : "Publish"}
              </Button>
              <Button color="error" startIcon={<DeleteOutlineRoundedIcon />} onClick={handleDelete}>Delete</Button>
            </>
          )
        }
      />

      <Stack direction="row" sx={{ gap: 0.75, flexWrap: "wrap", mb: 3 }}>
        {!p.is_published && <Chip size="small" color="warning" label="Draft — hidden from students" />}
        <Chip size="small" variant="outlined" label={teamLabel(p)} />
        {!p.is_individual && <Chip size="small" variant="outlined" label={FORMATION_LABEL[p.formation]} />}
        {p.topics_enabled && <Chip size="small" variant="outlined" color="secondary" label="Topic race" />}
        {p.allow_custom_topics && <Chip size="small" variant="outlined" color="secondary" label="Own ideas allowed" />}
      </Stack>

      <Paper variant="outlined" sx={{ mb: 3, px: 1 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" allowScrollButtonsMobile>
          <Tab value="overview" label="Overview" icon={<DashboardRoundedIcon fontSize="small" />} iconPosition="start" sx={{ minHeight: 52 }} />
          <Tab value="team" label={p.is_individual ? "Students" : "Teams"} icon={<GroupsRoundedIcon fontSize="small" />} iconPosition="start" sx={{ minHeight: 52 }} />
          {p.requires_topic && (
            <Tab value="topics" label="Topics" icon={<EmojiEventsRoundedIcon fontSize="small" />} iconPosition="start" sx={{ minHeight: 52 }} />
          )}
          <Tab value="submissions" label="Submissions" icon={<AssignmentTurnedInRoundedIcon fontSize="small" />} iconPosition="start" sx={{ minHeight: 52 }} />
          {!p.is_individual && (
            <Tab value="peer" label="Peer review" icon={<RateReviewRoundedIcon fontSize="small" />} iconPosition="start" sx={{ minHeight: 52 }} />
          )}
        </Tabs>
      </Paper>

      {tab === "overview" && (
        <Stack spacing={3}>
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.5 }}>
            <InfoTile icon={<GroupsRoundedIcon sx={{ fontSize: 16 }} />} label="Team" value={teamLabel(p)}
              hint={p.is_individual ? "Everyone works alone" : FORMATION_LABEL[p.formation]} />
            {!p.is_individual && (
              <InfoTile icon={<LockClockRoundedIcon sx={{ fontSize: 16 }} />} label="Teams lock"
                value={p.teams_lock_at ? new Date(p.teams_lock_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Not set"}
                hint={p.teams_lock_at ? relativeDue(p.teams_lock_at) : "Teams can change until the teacher locks them"} />
            )}
            {p.allow_custom_topics && (
              <InfoTile icon={<EmojiEventsRoundedIcon sx={{ fontSize: 16 }} />} label="Own ideas"
                value="Allowed" hint="Proposals need the teacher's approval" />
            )}
            {p.topics_enabled && (
              <InfoTile icon={<EmojiEventsRoundedIcon sx={{ fontSize: 16 }} />} label="Topic race"
                value={p.topics_open_at ? new Date(p.topics_open_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Open now"}
                hint={p.topics_open_at ? `opens ${relativeDue(p.topics_open_at)} · first come, first served` : "First come, first served"} />
            )}
            <InfoTile icon={<FlagRoundedIcon sx={{ fontSize: 16 }} />} label="Milestones" value={`${p.milestones.length} · ${fmt(totalPoints)} pts`} />
          </Stack>

          <Section title="About this project">
            <Typography sx={{ whiteSpace: "pre-wrap" }}>{p.description}</Typography>
          </Section>

          <Section title="Milestones" icon={<FlagRoundedIcon color="primary" />}>
            <Timeline milestones={p.milestones} canManage={p.can_manage} onEditRubric={setRubricFor} />
          </Section>
        </Stack>
      )}

      {tab === "team" && <TeamTab project={p} />}
      {tab === "topics" && p.requires_topic && <TopicsTab project={p} />}
      {tab === "submissions" && <SubmissionsTab project={p} />}
      {tab === "peer" && !p.is_individual && <PeerReviewTab project={p} />}

      <RubricEditorDialog
        open={Boolean(rubricFor)}
        milestone={rubricFor}
        onClose={() => setRubricFor(null)}
        onSave={async (criteria) => {
          setProject(await setRubric(p.id, rubricFor.id, criteria));
          setSnack({ severity: "success", message: criteria.length ? "Rubric saved — students can see it now." : "Rubric removed." });
        }}
      />

      <ProjectFormDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        project={p}
        onSubmit={async (payload) => {
          setProject(await updateProject(p.id, payload));
          setSnack({ severity: "success", message: "Project updated." });
        }}
      />

      <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
      </Snackbar>
    </Box>
  );
}
