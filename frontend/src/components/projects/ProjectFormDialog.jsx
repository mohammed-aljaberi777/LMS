/**
 * ProjectFormDialog — create or edit a course project.
 *
 * Props:
 *   open, onClose
 *   project   existing project (edit) or null (create)
 *   onSubmit  (payload) => Promise   payload matches ProjectCreate / ProjectUpdate
 */

import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import PersonRoundedIcon from "@mui/icons-material/PersonRounded";
import PeopleRoundedIcon from "@mui/icons-material/PeopleRounded";
import GroupsRoundedIcon from "@mui/icons-material/GroupsRounded";

import { fromLocalInput, toLocalInput } from "../../api/projects";

let mk = 0;
const inDays = (d) => {
  const t = new Date(Date.now() + d * 86_400_000);
  t.setHours(23, 59, 0, 0);
  return toLocalInput(t.toISOString());
};
const newMilestone = (title = "", days = 14, points = 100) => ({
  key: `m${++mk}`, id: null, title, description: "", due: inDays(days), points: String(points),
});

function initialState(p) {
  if (!p)
    return {
      title: "", description: "", kind: "group", min: "3", max: "5", formation: "self",
      lockAt: "", topicsEnabled: false, topicsOpenAt: "", allowCustom: false, ideasCloseAt: "",
      milestones: [newMilestone("Proposal", 14, 10), newMilestone("Final submission", 60, 90)],
    };
  const kind = p.team_max === 1 ? "individual" : p.team_min === 2 && p.team_max === 2 ? "pairs" : "group";
  return {
    title: p.title, description: p.description, kind,
    min: String(p.team_min), max: String(p.team_max), formation: p.formation,
    lockAt: toLocalInput(p.teams_lock_at), topicsEnabled: p.topics_enabled, topicsOpenAt: toLocalInput(p.topics_open_at),
    allowCustom: Boolean(p.allow_custom_topics), ideasCloseAt: toLocalInput(p.ideas_close_at),
    milestones: p.milestones.map((m) => ({
      key: `m${++mk}`, id: m.id, title: m.title, description: m.description || "", due: toLocalInput(m.due_date), points: String(m.max_points),
    })),
  };
}

export default function ProjectFormDialog({ open, onClose, project, onSubmit }) {
  const [f, setF] = useState(() => initialState(project));
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setF(initialState(project));
      setError(null);
    }
  }, [open, project]);

  const set = (patch) => setF((s) => ({ ...s, ...patch }));
  const setMs = (key, patch) => set({ milestones: f.milestones.map((m) => (m.key === key ? { ...m, ...patch } : m)) });

  function sizes() {
    if (f.kind === "individual") return [1, 1];
    if (f.kind === "pairs") return [2, 2];
    return [Number(f.min), Number(f.max)];
  }

  function validate() {
    if (f.title.trim().length < 3) return "Title must be at least 3 characters.";
    if (!f.description.trim()) return "Describe the project.";
    const [mn, mx] = sizes();
    if (f.kind === "group") {
      if (!Number.isInteger(mn) || !Number.isInteger(mx) || mn < 2 || mx > 10) return "Group size must be between 2 and 10.";
      if (mx < mn) return "Maximum team size can't be smaller than the minimum.";
    }
    if (!f.milestones.length) return "Add at least one milestone.";
    for (const m of f.milestones) {
      if (!m.title.trim()) return "Every milestone needs a title.";
      if (!m.due) return `"${m.title}" needs a due date.`;
      const pts = Number(m.points);
      if (!(pts > 0 && pts <= 1000)) return `"${m.title}": points must be between 1 and 1000.`;
    }
    const titles = f.milestones.map((m) => m.title.trim().toLowerCase());
    if (new Set(titles).size !== titles.length) return "Two milestones have the same title.";
    if (f.allowCustom && f.topicsEnabled && f.ideasCloseAt && f.topicsOpenAt && new Date(f.ideasCloseAt) > new Date(f.topicsOpenAt))
      return "The deadline for own ideas must be before the topic race starts.";
    return null;
  }

  async function submit(publish) {
    const err = validate();
    if (err) return setError(err);
    const [mn, mx] = sizes();
    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        title: f.title.trim(),
        description: f.description.trim(),
        team_min: mn,
        team_max: mx,
        formation: mx === 1 ? "self" : f.formation,
        teams_lock_at: mx === 1 ? null : fromLocalInput(f.lockAt),
        topics_enabled: f.topicsEnabled,
        topics_open_at: f.topicsEnabled ? fromLocalInput(f.topicsOpenAt) : null,
        allow_custom_topics: f.allowCustom,
        ideas_close_at: f.allowCustom ? fromLocalInput(f.ideasCloseAt) : null,
        milestones: f.milestones.map((m) => ({
          id: m.id,
          title: m.title.trim(),
          description: m.description.trim() || null,
          due_date: fromLocalInput(m.due),
          max_points: Number(m.points),
        })),
        is_published: publish,
      });
      onClose();
    } catch (e) {
      const d = e.response?.data?.detail;
      setError(typeof d === "string" ? d : Array.isArray(d) ? d[0]?.msg?.replace(/^Value error, /, "") : "Could not save the project.");
    } finally {
      setSaving(false);
    }
  }

  const totalPoints = f.milestones.reduce((s, m) => s + (Number(m.points) || 0), 0);
  const editing = Boolean(project);

  return (
    <Dialog open={open} onClose={() => !saving && onClose()} maxWidth="md" fullWidth>
      <DialogTitle>{editing ? "Edit project" : "New project"}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3}>
          {error && <Alert severity="error">{error}</Alert>}

          {/* -------- basics -------- */}
          <Stack spacing={2}>
            <TextField label="Title" value={f.title} onChange={(e) => set({ title: e.target.value })} fullWidth autoFocus
              placeholder="e.g. Design a database for a library" slotProps={{ htmlInput: { maxLength: 120 } }} />
            <TextField label="Description" value={f.description} onChange={(e) => set({ description: e.target.value })}
              fullWidth multiline minRows={4} placeholder="What should students build? What will be assessed?"
              slotProps={{ htmlInput: { maxLength: 5000 } }} />
          </Stack>

          <Divider />

          {/* -------- team -------- */}
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1.5 }}>Who works on it?</Typography>
            <ToggleButtonGroup exclusive value={f.kind} onChange={(_, v) => v && set({ kind: v })} sx={{ mb: 2, flexWrap: "wrap" }}>
              <ToggleButton value="individual" sx={{ px: 2.5, gap: 1 }}><PersonRoundedIcon fontSize="small" /> Individual</ToggleButton>
              <ToggleButton value="pairs" sx={{ px: 2.5, gap: 1 }}><PeopleRoundedIcon fontSize="small" /> Pairs</ToggleButton>
              <ToggleButton value="group" sx={{ px: 2.5, gap: 1 }}><GroupsRoundedIcon fontSize="small" /> Group</ToggleButton>
            </ToggleButtonGroup>

            {f.kind === "group" && (
              <Stack direction="row" spacing={2} sx={{ mb: 2, alignItems: "center" }}>
                <TextField label="Min members" type="number" size="small" value={f.min} onChange={(e) => set({ min: e.target.value })}
                  sx={{ width: 140 }} slotProps={{ htmlInput: { min: 2, max: 10 } }} />
                <Typography sx={{ color: "text.secondary" }}>to</Typography>
                <TextField label="Max members" type="number" size="small" value={f.max} onChange={(e) => set({ max: e.target.value })}
                  sx={{ width: 140 }} slotProps={{ htmlInput: { min: 2, max: 10 } }} />
              </Stack>
            )}

            {f.kind === "individual" ? (
              <Typography variant="body2" sx={{ color: "text.secondary" }}>Each student works alone.</Typography>
            ) : (
              <>
                <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>How are teams formed?</Typography>
                <RadioGroup value={f.formation} onChange={(e) => set({ formation: e.target.value })}>
                  <FormControlLabel value="self" control={<Radio size="small" />}
                    label={<span>Students form their own teams <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>(with an invite code)</Typography></span>} />
                  <FormControlLabel value="teacher" control={<Radio size="small" />} label="I'll assign the teams" />
                  <FormControlLabel value="random" control={<Radio size="small" />} label="Random teams (one click)" />
                </RadioGroup>
                <TextField label="Teams lock on (optional)" type="datetime-local" size="small" value={f.lockAt}
                  onChange={(e) => set({ lockAt: e.target.value })} sx={{ mt: 1.5, width: 280 }}
                  slotProps={{ inputLabel: { shrink: true } }}
                  helperText="After this, teams can't change — and anyone still without a team is placed in a random team automatically." />
              </>
            )}
          </Box>

          <Divider />

          {/* -------- topics -------- */}
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 0.5 }}>Topics</Typography>
            <FormControlLabel
              control={<Switch checked={f.topicsEnabled} onChange={(e) => set({ topicsEnabled: e.target.checked })} />}
              label={<Typography sx={{ fontWeight: 600 }}>Pick from my list (topic race)</Typography>}
            />
            <Typography variant="body2" sx={{ color: "text.secondary", ml: 6 }}>
              You add the topics in the Topics tab and choose how many {f.kind === "individual" ? "students" : "teams"} can take each one
              (1 = exclusive). First come, first served.
            </Typography>
            {f.topicsEnabled && (
              <TextField label="Picking opens at (optional)" type="datetime-local" size="small" value={f.topicsOpenAt}
                onChange={(e) => set({ topicsOpenAt: e.target.value })} sx={{ mt: 1.5, ml: 6, width: 280 }}
                slotProps={{ inputLabel: { shrink: true } }}
                helperText="Everyone starts at the same moment — fair for all. Empty = open right away." />
            )}
            <FormControlLabel
              sx={{ mt: 1.5 }}
              control={<Switch checked={f.allowCustom} onChange={(e) => set({ allowCustom: e.target.checked })} />}
              label={<Typography sx={{ fontWeight: 600 }}>{f.kind === "individual" ? "Students" : "Teams"} can propose their own idea</Typography>}
            />
            <Typography variant="body2" sx={{ color: "text.secondary", ml: 6 }}>
              You approve or reject each idea (you get an email for each one). Nobody can submit a milestone until their topic is approved.
            </Typography>
            {f.allowCustom && (
              <TextField label="Own ideas deadline (optional)" type="datetime-local" size="small" value={f.ideasCloseAt}
                onChange={(e) => set({ ideasCloseAt: e.target.value })} sx={{ mt: 1.5, ml: 6, width: 280 }}
                slotProps={{ inputLabel: { shrink: true } }}
                helperText={f.topicsEnabled
                  ? "Set it before the race opens and leave yourself time to review — teams then know whether they need to race."
                  : "After this, no new ideas can be sent."} />
            )}
          </Box>

          <Divider />

          {/* -------- milestones -------- */}
          <Box>
            <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", mb: 1.5 }}>
              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Milestones</Typography>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>Total {totalPoints} points · sorted by due date when saved</Typography>
              </Box>
              <Button startIcon={<AddRoundedIcon />} disabled={f.milestones.length >= 10}
                onClick={() => set({ milestones: [...f.milestones, newMilestone("", 30, 100)] })}>
                Add milestone
              </Button>
            </Stack>
            <Stack spacing={1.5}>
              {f.milestones.map((m, i) => (
                <Paper key={m.key} variant="outlined" sx={{ p: 2, bgcolor: "background.default" }}>
                  <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ alignItems: { md: "flex-start" } }}>
                    <TextField label={`Milestone ${i + 1}`} size="small" value={m.title} onChange={(e) => setMs(m.key, { title: e.target.value })}
                      placeholder="e.g. Proposal" sx={{ flex: 2 }} slotProps={{ htmlInput: { maxLength: 100 } }} />
                    <TextField label="Due" type="datetime-local" size="small" value={m.due} onChange={(e) => setMs(m.key, { due: e.target.value })}
                      sx={{ flex: 1.6, minWidth: 210 }} slotProps={{ inputLabel: { shrink: true } }} />
                    <TextField label="Points" type="number" size="small" value={m.points} onChange={(e) => setMs(m.key, { points: e.target.value })}
                      sx={{ width: { md: 100 } }} slotProps={{ htmlInput: { min: 1, max: 1000 } }} />
                    <Tooltip title="Remove">
                      <span>
                        <IconButton color="error" disabled={f.milestones.length <= 1}
                          onClick={() => set({ milestones: f.milestones.filter((x) => x.key !== m.key) })}>
                          <DeleteOutlineRoundedIcon />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </Stack>
                  <TextField size="small" fullWidth multiline placeholder="What should be delivered? (optional)" value={m.description}
                    onChange={(e) => setMs(m.key, { description: e.target.value })} sx={{ mt: 1.5 }}
                    slotProps={{ htmlInput: { maxLength: 1000 } }} />
                </Paper>
              ))}
            </Stack>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        {editing ? (
          <Button variant="contained" disabled={saving} onClick={() => submit(project.is_published)}>
            {saving ? <CircularProgress size={20} color="inherit" /> : "Save changes"}
          </Button>
        ) : (
          <>
            <Button disabled={saving} onClick={() => submit(false)}>Save as draft</Button>
            <Button variant="contained" disabled={saving} onClick={() => submit(true)}>
              {saving ? <CircularProgress size={20} color="inherit" /> : "Publish"}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
