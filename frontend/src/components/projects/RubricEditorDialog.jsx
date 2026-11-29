/**
 * RubricEditorDialog — the teacher builds a milestone's rubric.
 * Criteria (title, points, description) × levels (label, points).
 * The rubric total becomes the milestone's max points.
 *
 * Props: open, onClose, milestone, onSave(criteria) => Promise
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
  IconButton,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import AutoFixHighRoundedIcon from "@mui/icons-material/AutoFixHighRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";

import { defaultLevels } from "../../api/projects";

let k = 0;
const toForm = (c) => ({
  key: `c${++k}`, id: c?.id ?? null, title: c?.title ?? "", description: c?.description ?? "",
  max: String(c?.max_points ?? 10),
  levels: (c?.levels ?? defaultLevels(10)).map((lv) => ({ key: `l${++k}`, label: lv.label, points: String(lv.points) })),
});

export default function RubricEditorDialog({ open, onClose, milestone, onSave }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setRows(milestone?.rubric?.length ? milestone.rubric.map(toForm) : [toForm({ title: "", max_points: milestone?.max_points ?? 10 })]);
      setError(null);
    }
  }, [open, milestone]);

  const upd = (key, patch) => setRows((r) => r.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  const updLevel = (ck, lk, patch) => setRows((r) => r.map((c) => c.key !== ck ? c : { ...c, levels: c.levels.map((l) => (l.key === lk ? { ...l, ...patch } : l)) }));
  const total = rows.reduce((s, c) => s + (Number(c.max) || 0), 0);

  function validate() {
    if (!rows.length) return null;
    const titles = rows.map((c) => c.title.trim().toLowerCase());
    if (titles.some((t) => !t)) return "Every criterion needs a name.";
    if (new Set(titles).size !== titles.length) return "Two criteria have the same name.";
    for (const c of rows) {
      const mx = Number(c.max);
      if (!(mx > 0)) return `"${c.title}": points must be more than 0.`;
      if (!c.levels.length) return `"${c.title}": add at least one level.`;
      for (const l of c.levels) {
        if (!l.label.trim()) return `"${c.title}": every level needs a name.`;
        const p = Number(l.points);
        if (isNaN(p) || p < 0 || p > mx) return `"${c.title}": level "${l.label}" must be between 0 and ${mx}.`;
      }
    }
    return null;
  }

  async function save(remove = false) {
    const err = remove ? null : validate();
    if (err) return setError(err);
    setSaving(true);
    setError(null);
    try {
      await onSave(remove ? [] : rows.map((c) => ({
        id: c.id, title: c.title.trim(), description: c.description.trim() || null, max_points: Number(c.max),
        levels: c.levels.map((l) => ({ label: l.label.trim(), points: Number(l.points) })),
      })));
      onClose();
    } catch (e) {
      const d = e.response?.data?.detail;
      setError(typeof d === "string" ? d : Array.isArray(d) ? d[0]?.msg?.replace(/^Value error, /, "") : "Could not save the rubric.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={() => !saving && onClose()} maxWidth="md" fullWidth>
      <DialogTitle>Rubric · {milestone?.title}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            Students see the rubric before they start. When grading you click a level for each criterion and the total is
            calculated for you. The total (<strong>{total} pts</strong>) becomes this milestone's maximum.
          </Typography>
          {rows.map((c, i) => (
            <Paper key={c.key} variant="outlined" sx={{ p: 2, bgcolor: "background.default" }}>
              <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ alignItems: { md: "flex-start" }, mb: 1.5 }}>
                <TextField label={`Criterion ${i + 1}`} size="small" value={c.title} onChange={(e) => upd(c.key, { title: e.target.value })}
                  placeholder="e.g. Database design" sx={{ flex: 2 }} slotProps={{ htmlInput: { maxLength: 100 } }} />
                <TextField label="Points" type="number" size="small" value={c.max} onChange={(e) => upd(c.key, { max: e.target.value })}
                  sx={{ width: { md: 100 } }} slotProps={{ htmlInput: { min: 1, max: 1000 } }} />
                <Tooltip title="Fill levels from the points (100% / 75% / 50% / 25%)">
                  <Button size="small" startIcon={<AutoFixHighRoundedIcon />}
                    onClick={() => upd(c.key, { levels: defaultLevels(Number(c.max) || 0).map((lv) => ({ key: `l${++k}`, label: lv.label, points: String(lv.points) })) })}>
                    Auto levels
                  </Button>
                </Tooltip>
                <Tooltip title="Remove criterion">
                  <IconButton color="error" onClick={() => setRows(rows.filter((x) => x.key !== c.key))}><DeleteOutlineRoundedIcon /></IconButton>
                </Tooltip>
              </Stack>
              <TextField size="small" fullWidth placeholder="What is assessed? (optional)" value={c.description}
                onChange={(e) => upd(c.key, { description: e.target.value })} sx={{ mb: 1.5 }} slotProps={{ htmlInput: { maxLength: 500 } }} />
              <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, alignItems: "center" }}>
                {c.levels.map((l) => (
                  <Stack key={l.key} direction="row" spacing={0.5} sx={{ alignItems: "center", border: 1, borderColor: "divider", borderRadius: 1.5, p: 0.75, bgcolor: "background.paper" }}>
                    <TextField size="small" value={l.label} onChange={(e) => updLevel(c.key, l.key, { label: e.target.value })} sx={{ width: 110 }}
                      slotProps={{ htmlInput: { maxLength: 40 } }} />
                    <TextField size="small" type="number" value={l.points} onChange={(e) => updLevel(c.key, l.key, { points: e.target.value })} sx={{ width: 80 }} />
                    <IconButton size="small" disabled={c.levels.length <= 1} onClick={() => upd(c.key, { levels: c.levels.filter((x) => x.key !== l.key) })}>
                      <CloseRoundedIcon fontSize="small" />
                    </IconButton>
                  </Stack>
                ))}
                <Button size="small" disabled={c.levels.length >= 6} onClick={() => upd(c.key, { levels: [...c.levels, { key: `l${++k}`, label: "", points: "0" }] })}>
                  + Level
                </Button>
              </Stack>
            </Paper>
          ))}
          <Box>
            <Button startIcon={<AddRoundedIcon />} disabled={rows.length >= 10} onClick={() => setRows([...rows, toForm({ title: "", max_points: 10 })])}>
              Add criterion
            </Button>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        {milestone?.rubric?.length > 0 && (
          <Button color="error" disabled={saving} onClick={() => window.confirm("Remove this rubric?") && save(true)} sx={{ mr: "auto" }}>
            Remove rubric
          </Button>
        )}
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" disabled={saving || !rows.length} onClick={() => save(false)}>
          {saving ? <CircularProgress size={20} color="inherit" /> : `Save rubric (${total} pts)`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
