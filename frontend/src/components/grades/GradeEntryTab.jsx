/**
 * GradeEntryTab — spreadsheet-style mark entry for the teacher.
 *
 *  - Students in rows, assessment items in columns, live Final % + letter.
 *  - Type a mark, "EX" = excused, empty = no mark yet.
 *  - Enter / ↓ moves down, ↑ moves up, Tab moves right (like Excel).
 *  - Invalid cells turn red and block saving; edited cells are highlighted.
 *  - "Save draft" stores marks WITHOUT showing them to students.
 *  - Linked (assignment) cells fill automatically; typing over one is an
 *    override and needs a reason. Clearing it goes back to automatic.
 *  - CSV: download a template, fill it in Excel, import → preview → add to table.
 *
 *  - Eye button on each column: show that item's marks to students (e.g. Midterm).
 *    Changing a mark students can already see needs a reason (kept in the history).
 *
 * Props: courseId, configVersion (reload key), onGoToConfig(), onDirtyChange(bool), onChanged()
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  InputBase,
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
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import UploadFileRoundedIcon from "@mui/icons-material/UploadFileRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import LinkRoundedIcon from "@mui/icons-material/LinkRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import TableChartRoundedIcon from "@mui/icons-material/TableChartRounded";
import VisibilityRoundedIcon from "@mui/icons-material/VisibilityRounded";
import VisibilityOffRoundedIcon from "@mui/icons-material/VisibilityOffRounded";
import IconButton from "@mui/material/IconButton";
import PeopleAltRoundedIcon from "@mui/icons-material/PeopleAltRounded";

import { letterFor } from "../../api/grading";
import { apiError, computeFinal, getGradebook, importGradesPreview, publishComponent, saveGrades } from "../../api/gradebooks";
import { EmptyState, PageSkeleton } from "../ui";
import ChangeInfo from "./ChangeInfo";

const EX_WORDS = new Set(["ex", "exc", "excused"]);
const fmt = (n) => (n == null ? "" : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const cellKey = (sid, cid) => `${sid}|${cid}`;

/** Parse what the teacher typed. */
function parseRaw(raw, comp) {
  const t = raw.trim();
  if (t === "") return { value: null, excused: false };
  if (EX_WORDS.has(t.toLowerCase())) return { value: null, excused: true };
  const n = Number(t.replace(",", "."));
  if (isNaN(n)) return { error: "Not a number (use EX for excused)" };
  if (n < 0 || n > comp.max_score) return { error: `Must be between 0 and ${fmt(comp.max_score)}` };
  return { value: Math.round(n * 100) / 100, excused: false };
}

/** What a server cell looks like as text in the box. */
const cellText = (cell) => (cell.excused ? "EX" : cell.value == null ? "" : fmt(cell.value));

function downloadCsv(filename, rows) {
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const blob = new Blob(["﻿" + rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function GradeEntryTab({ courseId, configVersion, onGoToConfig, onDirtyChange, onChanged }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [edits, setEdits] = useState({}); // cellKey -> raw string
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState(null);
  const [importing, setImporting] = useState(false);
  const [snack, setSnack] = useState(null);
  const [visTarget, setVisTarget] = useState(null); // component to show/hide
  const tableRef = useRef(null);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setData(await getGradebook(courseId));
      setError(null);
    } catch (err) {
      setError(err.response?.status === 400 ? "not_configured" : apiError(err, "Could not load the grade table."));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    setLoading(true);
    setEdits({});
    load();
  }, [load, configVersion]);

  const comps = data?.components ?? [];
  const compById = useMemo(() => Object.fromEntries(comps.map((c) => [c.id, c])), [comps]);
  const readOnly = !data?.can_edit;

  // ---------- derived: effective cells, validity, live results ----------
  const view = useMemo(() => {
    if (!data) return { rows: [], invalid: 0, changes: [], overrides: 0, visibleChanges: 0 };
    let invalid = 0;
    const changes = [];
    let overrides = 0;
    let visibleChanges = 0;
    const rows = data.students.map((s) => {
      const cells = {};
      for (const c of comps) {
        const server = s.cells[c.id];
        const k = cellKey(s.student_id, c.id);
        const raw = edits[k];
        if (raw === undefined) {
          cells[c.id] = { ...server, text: cellText(server), edited: false };
          continue;
        }
        const parsed = parseRaw(raw, c);
        if (parsed.error) {
          invalid += 1;
          cells[c.id] = { ...server, text: raw, edited: true, error: parsed.error, value: null, excused: false };
          continue;
        }
        const linked = c.source !== "manual";
        // Clearing a linked cell = back to automatic.
        const eff =
          linked && parsed.value == null && !parsed.excused
            ? { ...server, value: server.auto_value, excused: false, source: "linked", reason: null }
            : { ...server, ...parsed, source: linked ? "override" : "manual" };
        const same =
          eff.excused === Boolean(server.excused) &&
          (eff.value ?? null) === (server.value ?? null) &&
          eff.source === server.source;
        cells[c.id] = { ...eff, text: raw, edited: !same };
        if (!same) {
          changes.push({ student_id: s.student_id, component_id: c.id, value: parsed.value, excused: parsed.excused });
          if (linked && (parsed.value != null || parsed.excused)) overrides += 1;
          if (c.is_published) visibleChanges += 1;
        }
      }
      const result = computeFinal(comps, cells);
      return { ...s, cells, result: { ...result, letter: letterFor(result.final_percent, data.scale) } };
    });
    return { rows, invalid, changes, overrides, visibleChanges };
  }, [data, edits, comps]);

  const dirty = view.changes.length > 0 || view.invalid > 0;
  const needsReason = view.overrides + view.visibleChanges;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Warn before closing the tab with unsaved marks.
  useEffect(() => {
    if (!dirty) return;
    const h = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const q = search.trim().toLowerCase();
  const visible = q ? view.rows.filter((r) => r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)) : view.rows;
  const completeCount = view.rows.filter((r) => r.result.complete).length;

  // ---------- keyboard navigation ----------
  function focusCell(r, c) {
    tableRef.current?.querySelector(`[data-cell="${r}-${c}"]`)?.focus();
  }
  function onKeyDown(e, r, c) {
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      focusCell(r + 1, c);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusCell(r - 1, c);
    }
  }

  // ---------- save ----------
  async function doSave(withReason) {
    setSaving(true);
    try {
      const changes = view.changes.map((ch) => {
        const comp = compById[ch.component_id];
        return comp.source !== "manual" || comp.is_published ? { ...ch, reason: withReason || null } : ch;
      });
      const fresh = await saveGrades(courseId, changes);
      setData(fresh);
      setEdits({});
      setReasonOpen(false);
      setReason("");
      setSnack({ severity: "success", message: `Saved ${changes.length} change${changes.length === 1 ? "" : "s"} as draft — not visible to students.` });
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Could not save the marks.") });
    } finally {
      setSaving(false);
    }
  }
  function handleSave() {
    if (view.invalid) return;
    if (needsReason > 0) setReasonOpen(true);
    else doSave(null);
  }

  // ---------- show / hide an item to students ----------
  async function toggleVisible(comp) {
    setSaving(true);
    try {
      setData(await publishComponent(courseId, comp.id, !comp.is_published));
      onChanged?.();
      setSnack({
        severity: "success",
        message: comp.is_published ? `${comp.name} is hidden from students again.` : `Students can now see their ${comp.name} marks.`,
      });
      setVisTarget(null);
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Action failed.") });
    } finally {
      setSaving(false);
    }
  }

  // ---------- CSV ----------
  function downloadTemplate() {
    const manual = comps.filter((c) => c.source === "manual");
    const rows = [["email", "name", ...manual.map((c) => c.name)]];
    for (const r of view.rows) rows.push([r.email, r.name, ...manual.map((c) => r.cells[c.id].text)]);
    downloadCsv(`${data.course_title} - marks.csv`, rows);
  }
  async function handleFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      setPreview(await importGradesPreview(courseId, file));
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Could not read that file.") });
    } finally {
      setImporting(false);
    }
  }
  function applyImport() {
    const next = { ...edits };
    for (const ch of preview.changes) next[cellKey(ch.student_id, ch.component_id)] = ch.excused ? "EX" : fmt(ch.value);
    setEdits(next);
    setSnack({ severity: "info", message: `${preview.changes.length} marks added to the table — review them, then Save draft.` });
    setPreview(null);
  }

  // ---------- render ----------
  if (loading) return <PageSkeleton variant="list" />;
  if (error === "not_configured")
    return (
      <Paper variant="outlined">
        <EmptyState
          icon={TableChartRoundedIcon}
          title="Set up the grading first"
          description="Add the assessment items and their weights in Configuration, then come back to enter marks."
          action={
            <Button variant="contained" onClick={onGoToConfig}>
              Go to Configuration
            </Button>
          }
        />
      </Paper>
    );
  if (error) return <Alert severity="error">{error}</Alert>;
  if (data.students.length === 0)
    return (
      <Paper variant="outlined">
        <EmptyState
          icon={PeopleAltRoundedIcon}
          title="No students yet"
          description="Marks can be entered once students enrol in this course."
        />
      </Paper>
    );

  const hasManual = comps.some((c) => c.source === "manual");
  const stickyLeft = { position: "sticky", left: 0, zIndex: 1, bgcolor: "background.paper", borderRight: 1, borderColor: "divider" };

  return (
    <>
      {data.status === "published" && (
        <Alert severity="success" icon={<LockRoundedIcon />}>
          Final grades are published — marks are <strong>locked</strong>. Corrections go through the admin.
        </Alert>
      )}

      {/* ---------- toolbar ---------- */}
      <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ alignItems: { md: "center" }, justifyContent: "space-between" }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap", gap: 1 }}>
          <TextField
            size="small"
            placeholder="Search students…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ width: 240 }}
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
          <Chip
            size="small"
            color={completeCount === view.rows.length ? "success" : "default"}
            label={`${completeCount} of ${view.rows.length} complete`}
          />
        </Stack>
        {!readOnly && hasManual && (
          <Stack direction="row" spacing={1}>
            <Button size="small" startIcon={<DownloadRoundedIcon />} onClick={downloadTemplate}>
              CSV template
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={importing ? <CircularProgress size={16} /> : <UploadFileRoundedIcon />}
              disabled={importing}
              onClick={() => fileRef.current?.click()}
            >
              Import CSV
            </Button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={handleFile} />
          </Stack>
        )}
      </Stack>

      {!readOnly && (
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          Type a mark · <strong>EX</strong> = excused · empty = no mark yet · <strong>Enter</strong> moves down,{" "}
          <strong>Tab</strong> moves right · <LinkRoundedIcon sx={{ fontSize: 13, verticalAlign: "middle" }} /> = filled
          from assignments (type to override, clear to go back)
        </Typography>
      )}

      {/* ---------- table ---------- */}
      <Paper variant="outlined" sx={{ overflow: "hidden" }}>
        <TableContainer ref={tableRef} sx={{ maxHeight: "65vh" }}>
          <Table stickyHeader size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ ...stickyLeft, zIndex: 3, minWidth: 200, fontWeight: 600 }}>Student</TableCell>
                {comps.map((c) => (
                  <TableCell key={c.id} align="center" sx={{ minWidth: 110, verticalAlign: "bottom" }}>
                    <Stack sx={{ alignItems: "center" }}>
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                        {c.source !== "manual" && <LinkRoundedIcon sx={{ fontSize: 14, color: "primary.main" }} />}
                        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                          {c.name}
                        </Typography>
                      </Stack>
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>
                        /{fmt(c.max_score)} · {fmt(c.weight)}%
                      </Typography>
                      {data.status !== "published" &&
                        (readOnly ? (
                          c.is_published && <Chip size="small" label="Visible" color="success" variant="outlined" sx={{ height: 18, fontSize: 10, mt: 0.25 }} />
                        ) : (
                          <Tooltip title={c.is_published ? "Students can see these marks — click to hide" : "Hidden from students — click to show"}>
                            <IconButton size="small" onClick={() => setVisTarget(c)} disabled={dirty}
                              sx={{ mt: 0.25, color: c.is_published ? "success.main" : "text.disabled" }}>
                              {c.is_published ? <VisibilityRoundedIcon sx={{ fontSize: 17 }} /> : <VisibilityOffRoundedIcon sx={{ fontSize: 17 }} />}
                            </IconButton>
                          </Tooltip>
                        ))}
                    </Stack>
                  </TableCell>
                ))}
                <TableCell align="center" sx={{ minWidth: 100, fontWeight: 600, borderLeft: 1, borderColor: "divider" }}>
                  Final
                </TableCell>
                <TableCell align="center" sx={{ minWidth: 70, fontWeight: 600 }}>
                  Letter
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {visible.map((s, ri) => {
                const failing = s.result.final_percent != null && s.result.final_percent < data.pass_mark;
                return (
                  <TableRow key={s.student_id} hover>
                    <TableCell sx={stickyLeft}>
                      <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                        <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>
                          {s.name}
                        </Typography>
                        {s.incomplete && (
                          <Tooltip title={`Incomplete${s.incomplete_reason ? `: ${s.incomplete_reason}` : ""}`}>
                            <Chip size="small" label="I" color="warning" sx={{ height: 18, fontSize: 11, fontWeight: 700 }} />
                          </Tooltip>
                        )}
                      </Stack>
                      <Typography variant="caption" sx={{ color: s.late_enrollment ? "warning.main" : "text.secondary" }} noWrap>
                        {s.late_enrollment ? "Enrolled after grades were published" : s.email}
                      </Typography>
                    </TableCell>

                    {comps.map((c, ci) => {
                      const cell = s.cells[c.id];
                      const k = cellKey(s.student_id, c.id);
                      const auto = cell.source === "linked" && !cell.edited;
                      const hint = cell.error
                        ? cell.error
                        : cell.source === "override"
                          ? `Override${cell.reason ? `: ${cell.reason}` : ""} · automatic value ${cell.auto_value == null ? "—" : fmt(cell.auto_value)}`
                          : cell.ungraded
                            ? (c.source === "project" ? `${cell.ungraded} project milestone${cell.ungraded > 1 ? "s" : ""} past due and not graded yet — grade ${cell.ungraded > 1 ? "them" : "it"} in the project` : `${cell.ungraded} submission${cell.ungraded > 1 ? "s" : ""} not graded yet — grade ${cell.ungraded > 1 ? "them" : "it"} in Assignments`)
                            : cell.pending
                              ? (c.source === "project" ? `${cell.pending} project milestone${cell.pending > 1 ? "s" : ""} not graded yet (not due)` : `${cell.pending} assignment${cell.pending > 1 ? "s" : ""} not due yet`)
                              : auto
                                ? (c.source === "project" ? "Filled automatically from the project (team points × peer share)" : "Filled automatically from assignments")
                                : "";
                      return (
                        <TableCell key={c.id} align="center" sx={{ p: 0.5 }}>
                          <Tooltip title={hint} disableHoverListener={!hint} placement="top">
                            <Box sx={{ position: "relative", display: "inline-flex" }}>
                              <InputBase
                                value={cell.text}
                                readOnly={readOnly}
                                onChange={(e) => setEdits((p) => ({ ...p, [k]: e.target.value }))}
                                onKeyDown={(e) => onKeyDown(e, ri, ci)}
                                onFocus={(e) => e.target.select()}
                                placeholder={cell.pending ? "…" : "—"}
                                slotProps={{
                                  input: {
                                    "data-cell": `${ri}-${ci}`,
                                    "aria-label": `${s.name} — ${c.name}`,
                                    style: { textAlign: "center" },
                                  },
                                }}
                                sx={(t) => ({
                                  width: 76,
                                  height: 34,
                                  px: 0.5,
                                  fontSize: 14,
                                  borderRadius: 1.5,
                                  border: 1,
                                  borderColor: cell.error ? "error.main" : cell.edited ? "warning.main" : "transparent",
                                  bgcolor: cell.error
                                    ? alpha(t.palette.error.main, 0.08)
                                    : cell.edited
                                      ? alpha(t.palette.warning.main, 0.12)
                                      : cell.excused
                                        ? alpha(t.palette.text.primary, 0.05)
                                        : "transparent",
                                  color: auto ? "text.secondary" : cell.excused ? "text.secondary" : "text.primary",
                                  fontStyle: auto ? "italic" : "normal",
                                  fontWeight: cell.excused ? 600 : 400,
                                  transition: "background-color .15s, border-color .15s",
                                  "&:hover": { borderColor: readOnly ? "transparent" : cell.error ? "error.main" : "divider" },
                                  "&.Mui-focused": { borderColor: cell.error ? "error.main" : "primary.main", bgcolor: "background.paper" },
                                })}
                              />
                              {(cell.ungraded > 0 || cell.source === "override" || (cell.pending > 0 && cell.value == null)) && !cell.error && (
                                <Box sx={{ position: "absolute", top: -4, right: -4, pointerEvents: "none" }}>
                                  {cell.source === "override" ? (
                                    <EditRoundedIcon sx={{ fontSize: 13, color: "secondary.main" }} />
                                  ) : cell.ungraded > 0 ? (
                                    <ErrorOutlineRoundedIcon sx={{ fontSize: 14, color: "warning.main" }} />
                                  ) : (
                                    <ScheduleRoundedIcon sx={{ fontSize: 13, color: "text.disabled" }} />
                                  )}
                                </Box>
                              )}
                            </Box>
                          </Tooltip>
                          {cell.history?.length > 0 && (
                            <Box component="span" sx={{ ml: 0.25 }}>
                              <ChangeInfo history={cell.history} size={14} label={c.name} />
                            </Box>
                          )}
                        </TableCell>
                      );
                    })}

                    <TableCell align="center" sx={{ borderLeft: 1, borderColor: "divider" }}>
                      {s.incomplete ? (
                        <Typography variant="caption" sx={{ color: "warning.main", fontWeight: 600 }}>Incomplete</Typography>
                      ) : s.result.complete ? (
                        <Typography variant="body2" sx={{ fontWeight: 700, color: failing ? "error.main" : "text.primary" }}>
                          {fmt(s.result.final_percent)}%
                        </Typography>
                      ) : s.result.all_excused ? (
                        <Typography variant="caption" sx={{ color: "text.secondary" }}>All excused</Typography>
                      ) : (
                        <Tooltip title={`${s.result.missing_count} item${s.result.missing_count > 1 ? "s" : ""} without a mark`}>
                          <Typography variant="caption" sx={{ color: "text.secondary" }}>
                            {s.result.current_percent != null ? `${fmt(s.result.current_percent)}% so far` : "—"}
                          </Typography>
                        </Tooltip>
                      )}
                    </TableCell>
                    <TableCell align="center">
                      {s.incomplete ? (
                        <Chip size="small" label="I" color="warning" sx={{ fontWeight: 700, minWidth: 40 }} />
                      ) : s.result.letter ? (
                        <Chip
                          size="small"
                          label={s.result.letter}
                          color={failing ? "error" : "primary"}
                          variant={failing ? "filled" : "outlined"}
                          sx={{ fontWeight: 700, minWidth: 40 }}
                        />
                      ) : (
                        <Typography variant="caption" sx={{ color: "text.disabled" }}>—</Typography>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {visible.length === 0 && (
                <TableRow>
                  <TableCell colSpan={comps.length + 3} align="center" sx={{ py: 4, color: "text.secondary" }}>
                    No student matches "{search}".
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      {/* ---------- save bar ---------- */}
      {!readOnly && (
        <Paper
          variant="outlined"
          sx={{ p: 2, position: "sticky", bottom: 16, zIndex: 4, boxShadow: dirty ? 4 : 0, transition: "box-shadow .2s" }}
        >
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}>
            <Typography variant="body2" sx={{ color: view.invalid ? "error.main" : dirty ? "text.primary" : "text.secondary" }}>
              {view.invalid
                ? `${view.invalid} invalid cell${view.invalid > 1 ? "s" : ""} — fix ${view.invalid > 1 ? "them" : "it"} to save.`
                : dirty
                  ? `${view.changes.length} unsaved change${view.changes.length > 1 ? "s" : ""}. Drafts are never shown to students.`
                  : "All marks saved as draft."}
            </Typography>
            <Stack direction="row" spacing={1}>
              <Button disabled={!dirty || saving} onClick={() => setEdits({})}>
                Discard
              </Button>
              <Button variant="contained" disabled={!view.changes.length || view.invalid > 0 || saving} onClick={handleSave}>
                {saving && !reasonOpen ? <CircularProgress size={20} color="inherit" /> : "Save draft"}
              </Button>
            </Stack>
          </Stack>
        </Paper>
      )}

      {/* ---------- override reason ---------- */}
      <Dialog open={reasonOpen} onClose={() => !saving && setReasonOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Reason for this change</DialogTitle>
        <DialogContent dividers>
          <Stack component="ul" spacing={0.5} sx={{ pl: 2.5, m: 0, mb: 2 }}>
            {view.visibleChanges > 0 && (
              <Typography component="li" variant="body2">
                {view.visibleChanges} change{view.visibleChanges > 1 ? "s" : ""} to marks <strong>students can already see</strong> — recorded in the grade history.
              </Typography>
            )}
            {view.overrides > 0 && (
              <Typography component="li" variant="body2">
                {view.overrides} mark{view.overrides > 1 ? "s" : ""} replace{view.overrides === 1 ? "s" : ""} values calculated from assignments.
              </Typography>
            )}
          </Stack>
          <TextField
            autoFocus
            fullWidth
            multiline
            minRows={2}
            label="Reason"
            placeholder="e.g. Rechecked the exam paper / submitted on paper"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 300 } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReasonOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button variant="contained" disabled={saving || reason.trim().length < 3} onClick={() => doSave(reason.trim())}>
            {saving ? <CircularProgress size={20} color="inherit" /> : "Save draft"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ---------- show / hide item ---------- */}
      <Dialog open={Boolean(visTarget)} onClose={() => !saving && setVisTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{visTarget?.is_published ? `Hide ${visTarget?.name}?` : `Show ${visTarget?.name} to students?`}</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2">
            {visTarget?.is_published
              ? "Students will no longer see these marks. The final result stays hidden until you publish final grades."
              : "Each student will see only their own mark for this item. You can still correct it later, but every change will need a reason and is recorded. The final result stays hidden until you publish final grades."}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setVisTarget(null)} disabled={saving}>Cancel</Button>
          <Button variant="contained" disabled={saving} onClick={() => toggleVisible(visTarget)}>
            {saving ? <CircularProgress size={20} color="inherit" /> : visTarget?.is_published ? "Hide" : "Show to students"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ---------- import preview ---------- */}
      <Dialog open={Boolean(preview)} onClose={() => setPreview(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Import preview</DialogTitle>
        <DialogContent dividers>
          {preview && (
            <Stack spacing={2}>
              <Alert severity={preview.changes.length ? "success" : "warning"}>
                Found <strong>{preview.changes.length}</strong> mark{preview.changes.length === 1 ? "" : "s"} for{" "}
                <strong>{preview.matched_students}</strong> student{preview.matched_students === 1 ? "" : "s"}. Nothing is saved
                yet — they'll be added to the table for you to review.
              </Alert>
              {preview.issues.length > 0 && (
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    Skipped ({preview.issues.length})
                  </Typography>
                  <Stack component="ul" spacing={0.5} sx={{ pl: 2.5, m: 0, maxHeight: 220, overflowY: "auto" }}>
                    {preview.issues.map((i) => (
                      <Typography component="li" variant="body2" key={i} sx={{ color: "text.secondary" }}>
                        {i}
                      </Typography>
                    ))}
                  </Stack>
                </Box>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPreview(null)}>Cancel</Button>
          <Button variant="contained" disabled={!preview?.changes.length} onClick={applyImport}>
            Add to table
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={Boolean(snack)}
        autoHideDuration={4000}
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
