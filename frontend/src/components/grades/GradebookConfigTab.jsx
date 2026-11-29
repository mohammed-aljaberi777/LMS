/**
 * GradebookConfigTab — the teacher defines HOW the course is assessed.
 *
 *  - Assessment items: name, category, type (paper/manual or linked assignments),
 *    weight %, max score. Add / remove / rename / reorder.
 *  - Weights must total exactly 100% before saving (checked here AND on the server).
 *  - Letter grades always follow the university scale (admin → Grading Scale).
 *
 * Props: courseId, config (GET /gradebook/config response), onSaved(newConfig)
 */

import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  LinearProgress,
  MenuItem,
  Paper,
  Select,
  Snackbar,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import ArrowUpwardRoundedIcon from "@mui/icons-material/ArrowUpwardRounded";
import ArrowDownwardRoundedIcon from "@mui/icons-material/ArrowDownwardRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import EditNoteRoundedIcon from "@mui/icons-material/EditNoteRounded";
import LinkRoundedIcon from "@mui/icons-material/LinkRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import ViewListRoundedIcon from "@mui/icons-material/ViewListRounded";
import GradingRoundedIcon from "@mui/icons-material/GradingRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";

import { listCourseAssignments } from "../../api/assignments";
import { listCourseProjects } from "../../api/projects";
import AccountTreeRoundedIcon from "@mui/icons-material/AccountTreeRounded";
import { apiError, saveGradebookConfig } from "../../api/gradebooks";
import { Section } from "../ui";

const CATEGORY_OPTIONS = ["Exams", "Quizzes", "Assignments", "Project", "Lab", "Participation"];

const TEMPLATES = [
  {
    label: "Midterm + Final",
    items: [
      { name: "Midterm", category: "Exams", weight: 40, max_score: 100 },
      { name: "Final Exam", category: "Exams", weight: 60, max_score: 100 },
    ],
  },
  {
    label: "Midterm + Project + Assignments",
    items: [
      { name: "Midterm", category: "Exams", weight: 30, max_score: 100 },
      { name: "Project", category: "Project", weight: 40, max_score: 100 },
      { name: "Assignments", category: "Assignments", weight: 30, max_score: 100, source: "assignments" },
    ],
  },
  {
    label: "Quizzes + Assignments + Project",
    items: [
      { name: "Quizzes", category: "Quizzes", weight: 20, max_score: 100 },
      { name: "Assignments", category: "Assignments", weight: 30, max_score: 100, source: "assignments" },
      { name: "Project", category: "Project", weight: 50, max_score: 100 },
    ],
  },
];

let rk = 0;
const toRow = (c = {}) => ({
  key: `c${++rk}`,
  id: c.id ?? null,
  name: c.name ?? "",
  category: c.category ?? "",
  weight: c.weight != null ? String(c.weight) : "",
  max_score: c.max_score != null ? String(c.max_score) : "100",
  source: c.source ?? "manual",
  assignment_ids: c.assignment_ids ?? [],
  assignment_method: c.assignment_method ?? "equal",
  project_id: c.project_id ?? "",
  has_grades: Boolean(c.has_grades),
  is_published: Boolean(c.is_published),
});

const snapshot = (rows) => JSON.stringify(rows.map(({ key, has_grades, is_published, ...x }) => x));

const num = (v) => (v === "" || v == null ? NaN : Number(v));
const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ""));

export default function GradebookConfigTab({ courseId, config, onSaved }) {
  const readOnly = !config.can_edit;
  const published = config.status === "published";

  const [rows, setRows] = useState(() => config.components.map(toRow));
  const [original, setOriginal] = useState(() => snapshot(config.components.map(toRow)));

  const [assignments, setAssignments] = useState([]);
  const [projects, setProjects] = useState([]);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(null); // list of destructive changes
  const [snack, setSnack] = useState(null);

  useEffect(() => {
    listCourseAssignments(courseId).then(setAssignments).catch(() => {});
    listCourseProjects(courseId).then(setProjects).catch(() => {});
  }, [courseId]);

  // Re-sync when the parent hands us a freshly saved config.
  useEffect(() => {
    const r = config.components.map(toRow);
    setRows(r);
    setOriginal(snapshot(r));
  }, [config]);

  const dirty = snapshot(rows) !== original;

  // ---------- derived ----------
  const total = useMemo(() => rows.reduce((s, r) => s + (isNaN(num(r.weight)) ? 0 : num(r.weight)), 0), [rows]);
  const totalRounded = Math.round(total * 100) / 100;
  const assignmentById = useMemo(() => Object.fromEntries(assignments.map((a) => [a.id, a])), [assignments]);
  const linkedElsewhere = (rowKey) =>
    new Set(rows.filter((r) => r.key !== rowKey && r.source === "assignments").flatMap((r) => r.assignment_ids));

  const problems = useMemo(() => {
    const p = [];
    if (rows.length === 0) p.push("Add at least one assessment item.");
    rows.forEach((r, i) => {
      const label = r.name.trim() || `Item ${i + 1}`;
      if (!r.name.trim()) p.push(`Item ${i + 1} needs a name.`);
      if (isNaN(num(r.weight)) || num(r.weight) <= 0) p.push(`${label}: weight must be more than 0%.`);
      if (isNaN(num(r.max_score)) || num(r.max_score) <= 0 || num(r.max_score) > 1000)
        p.push(`${label}: max score must be between 1 and 1000.`);
      if (r.source === "assignments" && r.assignment_ids.length === 0) p.push(`${label}: choose the assignments to link.`);
      if (r.source === "project" && !r.project_id) p.push(`${label}: choose the project to link.`);
    });
    const linkedProjects = rows.filter((r) => r.source === "project" && r.project_id).map((r) => r.project_id);
    if (new Set(linkedProjects).size !== linkedProjects.length) p.push("A project can be linked to only one item.");
    const names = rows.map((r) => r.name.trim().toLowerCase()).filter(Boolean);
    if (new Set(names).size !== names.length) p.push("Two items have the same name.");
    if (rows.length && Math.abs(totalRounded - 100) > 0.01) p.push(`Weights must total 100% (now ${fmt(totalRounded)}%).`);
    return p;
  }, [rows, totalRounded]);

  // ---------- row editing ----------
  const update = (key, patch) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (i, d) =>
    setRows((prev) => {
      const next = [...prev];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });
  const addRow = () => {
    const left = Math.max(0, Math.round((100 - total) * 100) / 100);
    setRows((prev) => [...prev, toRow({ weight: left || "" })]);
  };
  const applyTemplate = (t) => setRows(t.items.map((x) => toRow(x)));

  // ---------- save ----------
  async function save(confirmDestructive = false) {
    setSaving(true);
    try {
      const saved = await saveGradebookConfig(courseId, {
        components: rows.map((r) => ({
          id: r.id,
          name: r.name.trim(),
          category: r.category?.trim() || null,
          weight: num(r.weight),
          max_score: num(r.max_score),
          source: r.source,
          assignment_ids: r.source === "assignments" ? r.assignment_ids : [],
          project_id: r.source === "project" ? r.project_id : null,
          assignment_method: r.assignment_method,
        })),
        confirm_destructive: confirmDestructive,
      });
      setConfirm(null);
      onSaved(saved);
      setSnack({ severity: "success", message: "Grading setup saved." });
    } catch (err) {
      const d = err.response?.data?.detail;
      if (err.response?.status === 409 && d?.code === "confirm_required") {
        setConfirm(d.changes);
      } else {
        setSnack({ severity: "error", message: apiError(err, "Could not save the grading setup.") });
      }
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    setRows(config.components.map(toRow));
  }

  // ---------- render ----------
  const weightColor = Math.abs(totalRounded - 100) <= 0.01 ? "success" : totalRounded > 100 ? "error" : "warning";
  const left = Math.round((100 - totalRounded) * 100) / 100;

  return (
    <>
      {published && (
        <Alert severity="success" icon={<LockRoundedIcon />}>
          Final grades are published, so this grading setup is <strong>locked</strong> and can't be changed.
        </Alert>
      )}
      {!published && readOnly && (
        <Alert severity="info">Only the instructor who teaches this course can change its grading setup.</Alert>
      )}
      {!readOnly && config.status === "not_configured" && rows.length === 0 && (
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
            How is this course assessed?
          </Typography>
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
            Start from a template and adjust it, or build your own from scratch. Nothing is saved until you click
            Save.
          </Typography>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
            {TEMPLATES.map((t) => (
              <Button key={t.label} variant="outlined" onClick={() => applyTemplate(t)}>
                {t.label}
              </Button>
            ))}
            <Button startIcon={<AddRoundedIcon />} onClick={addRow}>
              Start from scratch
            </Button>
          </Stack>
        </Paper>
      )}

      {/* ================= Weight summary ================= */}
      {rows.length > 0 && (
        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "baseline", mb: 1 }}>
            <Typography variant="subtitle2">Total weight</Typography>
            <Typography variant="h5" sx={{ fontWeight: 700, color: `${weightColor}.main` }}>
              {fmt(totalRounded)}%
            </Typography>
          </Stack>
          <LinearProgress
            variant="determinate"
            value={Math.min(totalRounded, 100)}
            color={weightColor}
            sx={{ height: 10, borderRadius: 5 }}
          />
          <Typography variant="caption" sx={{ display: "block", mt: 1, color: `${weightColor}.main` }}>
            {weightColor === "success"
              ? "Perfect — weights add up to 100%."
              : left > 0
                ? `${fmt(left)}% still to assign.`
                : `${fmt(-left)}% too much — reduce some weights.`}
          </Typography>
        </Paper>
      )}

      {/* ================= Items ================= */}
      {rows.length > 0 && (
        <Section
          title="Assessment items"
          icon={<ViewListRoundedIcon color="primary" />}
          action={
            !readOnly && (
              <Button startIcon={<AddRoundedIcon />} onClick={addRow} disabled={rows.length >= 30}>
                Add item
              </Button>
            )
          }
        >
          <Stack spacing={1.5}>
            {rows.map((r, i) => {
              const taken = linkedElsewhere(r.key);
              const linkedMax = r.assignment_ids.reduce((s, id) => s + (assignmentById[id]?.max_points ?? 0), 0);
              return (
                <Paper key={r.key} variant="outlined" sx={{ p: 2, bgcolor: "background.default" }}>
                  <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ alignItems: { md: "flex-start" } }}>
                    <TextField
                      label="Name"
                      size="small"
                      value={r.name}
                      disabled={readOnly}
                      onChange={(e) => update(r.key, { name: e.target.value })}
                      placeholder="e.g. Midterm"
                      sx={{ flex: 2, minWidth: 160 }}
                      slotProps={{ htmlInput: { maxLength: 60 } }}
                    />
                    <Autocomplete
                      freeSolo
                      size="small"
                      options={CATEGORY_OPTIONS}
                      value={r.category}
                      disabled={readOnly}
                      onInputChange={(_, v) => update(r.key, { category: v })}
                      renderInput={(params) => <TextField {...params} label="Category (optional)" />}
                      sx={{ flex: 1.4, minWidth: 150 }}
                    />
                    <Select
                      size="small"
                      value={r.source}
                      disabled={readOnly}
                      onChange={(e) => update(r.key, { source: e.target.value })}
                      sx={{ flex: 1.4, minWidth: 170 }}
                    >
                      <MenuItem value="manual">
                        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                          <EditNoteRoundedIcon fontSize="small" /> <span>Manual entry</span>
                        </Stack>
                      </MenuItem>
                      <MenuItem value="assignments">
                        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                          <LinkRoundedIcon fontSize="small" /> <span>Linked assignments</span>
                        </Stack>
                      </MenuItem>
                      <MenuItem value="project">
                        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                          <AccountTreeRoundedIcon fontSize="small" /> <span>Linked project</span>
                        </Stack>
                      </MenuItem>
                    </Select>
                    <TextField
                      label="Weight"
                      size="small"
                      type="number"
                      value={r.weight}
                      disabled={readOnly}
                      onChange={(e) => update(r.key, { weight: e.target.value })}
                      sx={{ width: { md: 110 } }}
                      slotProps={{
                        htmlInput: { min: 0, max: 100, step: 0.5 },
                        input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
                      }}
                    />
                    <TextField
                      label="Out of"
                      size="small"
                      type="number"
                      value={r.max_score}
                      disabled={readOnly}
                      onChange={(e) => update(r.key, { max_score: e.target.value })}
                      sx={{ width: { md: 100 } }}
                      slotProps={{ htmlInput: { min: 1, max: 1000 } }}
                    />
                    {!readOnly && (
                      <Stack direction="row" sx={{ alignSelf: { xs: "flex-end", md: "center" } }}>
                        <Tooltip title="Move up">
                          <span>
                            <IconButton size="small" disabled={i === 0} onClick={() => move(i, -1)}>
                              <ArrowUpwardRoundedIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                        <Tooltip title="Move down">
                          <span>
                            <IconButton size="small" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                              <ArrowDownwardRoundedIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                        <Tooltip title="Remove">
                          <IconButton size="small" color="error" onClick={() => setRows((p) => p.filter((x) => x.key !== r.key))}>
                            <DeleteOutlineRoundedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    )}
                  </Stack>

                  {(r.has_grades || r.is_published) && (
                    <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                      {r.has_grades && <Chip size="small" variant="outlined" label="Marks entered" />}
                      {r.is_published && <Chip size="small" color="success" variant="outlined" label="Visible to students" />}
                    </Stack>
                  )}

                  {/* ---- Linked assignments ---- */}
                  {r.source === "project" && (
                    <Box sx={{ mt: 1.5, pl: { md: 2.5 }, borderLeft: { md: 3 }, borderColor: { md: "secondary.light" } }}>
                      {projects.length === 0 ? (
                        <Alert severity="warning" sx={{ py: 0 }}>This course has no projects yet. Create one first, or switch to manual entry.</Alert>
                      ) : (
                        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: { sm: "center" } }}>
                          <Select size="small" displayEmpty value={r.project_id} disabled={readOnly}
                            onChange={(e) => update(r.key, { project_id: e.target.value })} sx={{ minWidth: 240 }}>
                            <MenuItem value="" disabled><em>Choose a project</em></MenuItem>
                            {projects.map((pr) => (
                              <MenuItem key={pr.id} value={pr.id}
                                disabled={rows.some((o) => o.key !== r.key && o.source === "project" && o.project_id === pr.id)}>
                                {pr.title} · {pr.milestones.reduce((s, m) => s + m.max_points, 0)} pts
                              </MenuItem>
                            ))}
                          </Select>
                          <Typography variant="caption" sx={{ color: "text.secondary" }}>
                            Each student gets: team points × their peer-review share ÷ project total × {num(r.max_score) || "max"}.
                            Filled in once every milestone is graded.
                          </Typography>
                        </Stack>
                      )}
                    </Box>
                  )}

                  {r.source === "assignments" && (
                    <Box sx={{ mt: 1.5, pl: { md: 1 }, borderLeft: { md: 3 }, borderColor: { md: "primary.light" } }}>
                      {assignments.length === 0 ? (
                        <Alert severity="warning" sx={{ py: 0 }}>
                          This course has no assignments yet. Create assignments first, or switch this item to manual
                          entry.
                        </Alert>
                      ) : (
                        <Stack spacing={1.5} sx={{ pl: { md: 1.5 } }}>
                          <Autocomplete
                            multiple
                            size="small"
                            disableCloseOnSelect
                            disabled={readOnly}
                            options={assignments.map((a) => a.id)}
                            value={r.assignment_ids}
                            getOptionLabel={(id) => assignmentById[id]?.title ?? "Deleted assignment"}
                            getOptionDisabled={(id) => taken.has(id)}
                            renderOption={(props, id) => {
                              const { key, ...rest } = props;
                              const a = assignmentById[id];
                              return (
                                <li key={key} {...rest}>
                                  <Stack direction="row" sx={{ justifyContent: "space-between", width: "100%" }}>
                                    <span>{a?.title}</span>
                                    <Typography variant="caption" sx={{ color: "text.secondary" }}>
                                      {taken.has(id) ? "used in another item" : `${a?.max_points ?? 100} pts`}
                                    </Typography>
                                  </Stack>
                                </li>
                              );
                            }}
                            onChange={(_, v) => update(r.key, { assignment_ids: v })}
                            renderInput={(params) => (
                              <TextField {...params} label="Assignments included" placeholder="Choose assignments" />
                            )}
                          />
                          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: { sm: "center" } }}>
                            <ToggleButtonGroup
                              size="small"
                              exclusive
                              disabled={readOnly}
                              value={r.assignment_method}
                              onChange={(_, v) => v && update(r.key, { assignment_method: v })}
                            >
                              <ToggleButton value="equal">Equal weight</ToggleButton>
                              <ToggleButton value="points">By points</ToggleButton>
                            </ToggleButtonGroup>
                            <Typography variant="caption" sx={{ color: "text.secondary" }}>
                              {r.assignment_method === "equal"
                                ? `Each assignment counts the same (average of percentages)${r.assignment_ids.length ? ` — ${fmt(num(r.weight) / r.assignment_ids.length || 0)}% each` : ""}.`
                                : `Bigger assignments count more (total points earned ÷ ${linkedMax || "total"} points).`}{" "}
                              Missing work after the due date counts as 0.
                            </Typography>
                          </Stack>
                        </Stack>
                      )}
                    </Box>
                  )}
                </Paper>
              );
            })}
          </Stack>
        </Section>
      )}

      {/* ================= Letter scale (read-only) ================= */}
      {rows.length > 0 && (
        <Section title="Letter grades" icon={<GradingRoundedIcon color="primary" />}>
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.75 }}>
            {config.effective_scale.map((e) => (
              <Chip key={e.letter} size="small" variant="outlined" label={`${e.letter} ≥ ${fmt(e.min_percent)}%`} />
            ))}
          </Stack>
          <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1.5 }}>
            The university's scale · pass mark {fmt(config.effective_pass_mark)}% · managed by the admin
          </Typography>
        </Section>
      )}

      {/* ================= Save bar ================= */}
      {!readOnly && rows.length > 0 && (
        <Paper
          variant="outlined"
          sx={{ p: 2, position: "sticky", bottom: 16, zIndex: 2, boxShadow: dirty ? 4 : 0, transition: "box-shadow .2s" }}
        >
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}>
            <Box sx={{ minWidth: 0 }}>
              {problems.length > 0 ? (
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", color: "warning.dark" }}>
                  <WarningAmberRoundedIcon fontSize="small" />
                  <Typography variant="body2">
                    {problems[0]}
                    {problems.length > 1 && ` (+${problems.length - 1} more)`}
                  </Typography>
                </Stack>
              ) : (
                <Typography variant="body2" sx={{ color: dirty ? "text.primary" : "text.secondary" }}>
                  {dirty ? "You have unsaved changes." : "All changes saved."}
                </Typography>
              )}
            </Box>
            <Stack direction="row" spacing={1}>
              <Button disabled={!dirty || saving} onClick={discard}>
                Discard
              </Button>
              <Button variant="contained" disabled={!dirty || saving || problems.length > 0} onClick={() => save(false)}>
                {saving ? <CircularProgress size={20} color="inherit" /> : "Save setup"}
              </Button>
            </Stack>
          </Stack>
        </Paper>
      )}

      {/* ================= Destructive confirm ================= */}
      <Dialog open={Boolean(confirm)} onClose={() => !saving && setConfirm(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Delete entered marks?</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            This change will permanently remove marks you've already entered:
          </Typography>
          <Stack component="ul" spacing={0.5} sx={{ pl: 2.5, m: 0 }}>
            {confirm?.map((c) => (
              <Typography component="li" variant="body2" key={c}>
                {c}
              </Typography>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)} disabled={saving}>
            Cancel
          </Button>
          <Button color="error" variant="contained" disabled={saving} onClick={() => save(true)}>
            {saving ? <CircularProgress size={20} color="inherit" /> : "Delete marks & save"}
          </Button>
        </DialogActions>
      </Dialog>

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
    </>
  );
}
