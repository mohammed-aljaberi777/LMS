/**
 * AdminGradingScalePage — URL: /admin/grading-scale (admin only)
 *
 * The university's default letter-grade scale + pass mark.
 * Courses use this scale unless the instructor defines their own.
 * Already-published results keep their letter (snapshot), so editing here
 * never rewrites official grades.
 */

import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  InputAdornment,
  Paper,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import GradingRoundedIcon from "@mui/icons-material/GradingRounded";
import FlagRoundedIcon from "@mui/icons-material/FlagRounded";

import { getGradingSettings, updateGradingSettings, validateScale } from "../api/grading";
import { PageHeader, PageSkeleton, Section } from "../components/ui";

let rowKey = 0;
const withKeys = (scale) =>
  scale.map((e) => ({
    key: ++rowKey,
    letter: e.letter,
    min_percent: String(e.min_percent),
    points: e.points == null ? "" : String(e.points),
  }));

const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export default function AdminGradingScalePage() {
  const [rows, setRows] = useState([]);
  const [passMark, setPassMark] = useState("60");
  const [meta, setMeta] = useState(null); // { updated_at, updated_by_name, is_default }
  const [original, setOriginal] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [snack, setSnack] = useState(null);

  function applySettings(s) {
    const r = withKeys(s.scale);
    setRows(r);
    setPassMark(String(s.pass_mark));
    setMeta(s);
    setOriginal(JSON.stringify({ r: r.map(({ key, ...x }) => x), p: String(s.pass_mark) }));
  }

  useEffect(() => {
    getGradingSettings()
      .then(applySettings)
      .catch((err) => setLoadError(err.response?.data?.detail || "Could not load the grading scale."))
      .finally(() => setLoading(false));
  }, []);

  const dirty = useMemo(
    () => JSON.stringify({ r: rows.map(({ key, ...x }) => x), p: passMark }) !== original,
    [rows, passMark, original],
  );

  const scaleError = validateScale(rows);
  const passError =
    passMark === "" || isNaN(Number(passMark)) || Number(passMark) <= 0 || Number(passMark) > 100
      ? "Pass mark must be between 0 and 100."
      : null;
  const pointsError = rows.some(
    (r) => r.points !== "" && (isNaN(Number(r.points)) || Number(r.points) < 0 || Number(r.points) > 10),
  )
    ? "GPA points must be between 0 and 10 (or left empty)."
    : null;
  const error = scaleError || passError || pointsError;

  // Sorted view with the percentage range each letter covers.
  const preview = useMemo(() => {
    if (scaleError) return [];
    const sorted = [...rows]
      .map((r) => ({ ...r, min: Number(r.min_percent) }))
      .sort((a, b) => b.min - a.min);
    return sorted.map((r, i) => ({
      ...r,
      max: i === 0 ? 100 : sorted[i - 1].min - 0.01,
    }));
  }, [rows, scaleError]);

  function updateRow(key, field, value) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  }

  async function handleSave() {
    if (error) return;
    setSaving(true);
    try {
      const saved = await updateGradingSettings({
        scale: rows.map((r) => ({
          letter: r.letter.trim().toUpperCase(),
          min_percent: Number(r.min_percent),
          points: r.points === "" ? null : Number(r.points),
        })),
        pass_mark: Number(passMark),
      });
      applySettings(saved);
      setSnack({ severity: "success", message: "Grading scale saved." });
    } catch (err) {
      const d = err.response?.data?.detail;
      setSnack({
        severity: "error",
        message: typeof d === "string" ? d : Array.isArray(d) ? d[0]?.msg : "Could not save the scale.",
      });
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <PageSkeleton variant="list" />;
  if (loadError) return <Alert severity="error">{loadError}</Alert>;

  const pass = Number(passMark);

  return (
    <Box sx={{ maxWidth: 960 }}>
      <PageHeader
        eyebrow="Admin · Grades"
        title="Grading scale"
        description="The university's default letter grades. Every course uses this scale unless its instructor defines a custom one. Published results keep the letter they were given, so changes here never rewrite official grades."
        actions={
          <>
            <Button disabled={!dirty || saving} onClick={() => applySettings(meta)}>
              Discard
            </Button>
            <Button variant="contained" disabled={!dirty || Boolean(error) || saving} onClick={handleSave}>
              {saving ? <CircularProgress size={20} color="inherit" /> : "Save changes"}
            </Button>
          </>
        }
      />

      {meta?.is_default ? (
        <Alert severity="info" sx={{ mb: 3 }}>
          You're seeing the built-in defaults. They aren't saved yet — adjust them to match your university and
          click <strong>Save changes</strong>.
        </Alert>
      ) : (
        meta?.updated_at && (
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
            Last updated {new Date(meta.updated_at).toLocaleString()}
            {meta.updated_by_name && ` by ${meta.updated_by_name}`}
          </Typography>
        )
      )}

      {error && dirty && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {/* -------- Visual preview -------- */}
      {preview.length > 0 && (
        <Paper variant="outlined" sx={{ p: 2.5, mb: 3 }}>
          <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
            Preview (0% → 100%)
          </Typography>
          <Box sx={{ position: "relative" }}>
            <Stack direction="row" sx={{ height: 36, borderRadius: 1.5, overflow: "hidden", border: 1, borderColor: "divider" }}>
              {[...preview].reverse().map((r) => {
                const failing = r.max < pass;
                return (
                  <Tooltip key={r.key} title={`${r.letter.toUpperCase()}: ${fmt(r.min)}% – ${fmt(r.max)}%`}>
                    <Box
                      sx={{
                        flexGrow: 0,
                        flexBasis: `${Math.max(r.max - r.min + 0.01, 0)}%`,
                        display: "grid",
                        placeItems: "center",
                        fontSize: 12,
                        fontWeight: 700,
                        borderRight: 1,
                        borderColor: "background.paper",
                        color: failing ? "error.main" : "primary.dark",
                        bgcolor: (t) => alpha(failing ? t.palette.error.main : t.palette.primary.main, failing ? 0.12 : 0.1 + (r.min / 100) * 0.35),
                        minWidth: 0,
                        overflow: "hidden",
                      }}
                    >
                      {r.letter.toUpperCase()}
                    </Box>
                  </Tooltip>
                );
              })}
            </Stack>
            {!passError && (
              <Tooltip title={`Pass mark: ${passMark}%`}>
                <Box
                  sx={{
                    position: "absolute",
                    top: -6,
                    bottom: -6,
                    left: `${pass}%`,
                    width: 2,
                    bgcolor: "error.main",
                    borderRadius: 1,
                  }}
                />
              </Tooltip>
            )}
          </Box>
          <Stack direction="row" sx={{ justifyContent: "space-between", mt: 1 }}>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>0%</Typography>
            <Typography variant="caption" sx={{ color: "error.main" }}>
              Pass mark {passError ? "—" : `${passMark}%`}
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>100%</Typography>
          </Stack>
        </Paper>
      )}

      {/* -------- Pass mark -------- */}
      <Section title="Pass mark" icon={<FlagRoundedIcon color="primary" />} sx={{ mb: 3 }}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "center" } }}>
          <TextField
            label="Minimum to pass"
            value={passMark}
            onChange={(e) => setPassMark(e.target.value)}
            type="number"
            size="small"
            error={Boolean(passError)}
            sx={{ width: 200 }}
            slotProps={{
              htmlInput: { min: 0, max: 100, step: 0.5 },
              input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
            }}
          />
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            Students with a final percentage below this fail the course. Used by "What do I need to pass?" and
            the pass-rate statistics.
          </Typography>
        </Stack>
      </Section>

      {/* -------- Scale table -------- */}
      <Section
        title="Letter grades"
        icon={<GradingRoundedIcon color="primary" />}
        flush
        action={
          <Button
            startIcon={<AddRoundedIcon />}
            disabled={rows.length >= 20}
            onClick={() => setRows((p) => [...p, { key: ++rowKey, letter: "", min_percent: "", points: "" }])}
          >
            Add letter
          </Button>
        }
      >
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 600, width: 140 }}>Letter</TableCell>
                <TableCell sx={{ fontWeight: 600, width: 170 }}>Starts at</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Covers</TableCell>
                <TableCell sx={{ fontWeight: 600, width: 170 }}>GPA points (optional)</TableCell>
                <TableCell align="right" sx={{ width: 60 }} />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => {
                const p = preview.find((x) => x.key === r.key);
                return (
                  <TableRow key={r.key} hover>
                    <TableCell>
                      <TextField
                        value={r.letter}
                        onChange={(e) => updateRow(r.key, "letter", e.target.value.toUpperCase())}
                        size="small"
                        placeholder="e.g. B+"
                        slotProps={{ htmlInput: { maxLength: 3 } }}
                      />
                    </TableCell>
                    <TableCell>
                      <TextField
                        value={r.min_percent}
                        onChange={(e) => updateRow(r.key, "min_percent", e.target.value)}
                        type="number"
                        size="small"
                        slotProps={{
                          htmlInput: { min: 0, max: 100, step: 0.5 },
                          input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ color: p && p.max < pass ? "error.main" : "text.secondary" }}>
                        {p ? `${fmt(p.min)}% – ${fmt(p.max)}%` : "—"}
                        {p && p.max < pass && " · fail"}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <TextField
                        value={r.points}
                        onChange={(e) => updateRow(r.key, "points", e.target.value)}
                        type="number"
                        size="small"
                        placeholder="e.g. 4.0"
                        slotProps={{ htmlInput: { min: 0, max: 10, step: 0.25 } }}
                      />
                    </TableCell>
                    <TableCell align="right">
                      <Tooltip title="Remove">
                        <span>
                          <IconButton
                            color="error"
                            disabled={rows.length <= 2}
                            onClick={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}
                          >
                            <DeleteOutlineRoundedIcon />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
        <Typography variant="caption" sx={{ display: "block", color: "text.secondary", px: 3, py: 1.5 }}>
          </Typography>
      </Section>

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
