/**
 * QuizBuilderDialog — create or edit a quiz.
 *
 * Props:
 *  - open (bool)
 *  - onClose ()
 *  - initialQuiz: full quiz from GET /quizzes/{id} (instructor view) or null to create
 *  - onSave (payload) → Promise
 *
 * If the quiz already has attempts, questions are locked (the backend rejects
 * question changes) — we show them read-only and only send settings.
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
  InputAdornment,
  Paper,
  Radio,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import RuleRoundedIcon from "@mui/icons-material/RuleRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";

let keySeq = 0;
const newKey = () => `q${++keySeq}`;

const blankMcq = () => ({
  key: newKey(),
  text: "",
  options: ["", "", "", ""],
  correct_index: 0,
  points: 1,
});

const blankTrueFalse = () => ({
  key: newKey(),
  text: "",
  options: ["True", "False"],
  correct_index: 0,
  points: 1,
});

export default function QuizBuilderDialog({ open, onClose, initialQuiz, onSave }) {
  const isEdit = Boolean(initialQuiz);
  const locked = isEdit && (initialQuiz.attempt_count ?? 0) > 0;

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [timeLimit, setTimeLimit] = useState(""); // "" = no limit
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [showAnswers, setShowAnswers] = useState(true);
  const [questions, setQuestions] = useState([]);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Load values whenever the dialog opens.
  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initialQuiz) {
      setTitle(initialQuiz.title || "");
      setDescription(initialQuiz.description || "");
      setTimeLimit(initialQuiz.time_limit_minutes ?? "");
      setMaxAttempts(initialQuiz.max_attempts ?? 1);
      setShowAnswers(initialQuiz.show_answers_after_submit ?? true);
      setQuestions(
        (initialQuiz.questions || []).map((q) => ({
          key: newKey(),
          text: q.text,
          options: [...q.options],
          correct_index: q.correct_index ?? 0,
          points: q.points,
        })),
      );
    } else {
      setTitle("");
      setDescription("");
      setTimeLimit("");
      setMaxAttempts(1);
      setShowAnswers(true);
      setQuestions([blankMcq()]);
    }
  }, [open, initialQuiz]);

  // ---------- question editing helpers ----------
  function updateQuestion(key, patch) {
    setQuestions((prev) => prev.map((q) => (q.key === key ? { ...q, ...patch } : q)));
  }
  function updateOption(key, idx, value) {
    setQuestions((prev) =>
      prev.map((q) =>
        q.key === key ? { ...q, options: q.options.map((o, i) => (i === idx ? value : o)) } : q,
      ),
    );
  }
  function addOption(key) {
    setQuestions((prev) =>
      prev.map((q) => (q.key === key && q.options.length < 6 ? { ...q, options: [...q.options, ""] } : q)),
    );
  }
  function removeOption(key, idx) {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.key !== key || q.options.length <= 2) return q;
        const options = q.options.filter((_, i) => i !== idx);
        let correct = q.correct_index;
        if (idx === correct) correct = 0;
        else if (idx < correct) correct -= 1;
        return { ...q, options, correct_index: correct };
      }),
    );
  }
  function removeQuestion(key) {
    setQuestions((prev) => prev.filter((q) => q.key !== key));
  }

  const totalPoints = questions.reduce((s, q) => s + (Number(q.points) || 0), 0);

  function handleClose() {
    if (saving) return;
    onClose();
  }

  async function handleSave() {
    setError(null);
    if (title.trim().length < 3) {
      setError("Title must be at least 3 characters.");
      return;
    }
    const limit = timeLimit === "" ? null : Number(timeLimit);
    if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 300)) {
      setError("Time limit must be a whole number of minutes (1–300), or empty for no limit.");
      return;
    }
    const attempts = Number(maxAttempts);
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > 10) {
      setError("Max attempts must be between 1 and 10.");
      return;
    }

    if (!locked) {
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        if (!q.text.trim()) {
          setError(`Question ${i + 1} has no text.`);
          return;
        }
        if (q.options.some((o) => !o.trim())) {
          setError(`Question ${i + 1} has an empty option.`);
          return;
        }
        const pts = Number(q.points);
        if (!(pts > 0 && pts <= 100)) {
          setError(`Question ${i + 1}: points must be between 0 and 100.`);
          return;
        }
      }
    }

    const payload = {
      title: title.trim(),
      description: description.trim() || null,
      max_attempts: attempts,
      show_answers_after_submit: showAnswers,
    };
    if (limit !== null) payload.time_limit_minutes = limit;
    else if (isEdit) payload.clear_time_limit = true;

    if (!locked) {
      payload.questions = questions.map((q) => ({
        text: q.text.trim(),
        options: q.options.map((o) => o.trim()),
        correct_index: q.correct_index,
        points: Number(q.points),
      }));
    }

    setSaving(true);
    try {
      await onSave(payload);
      onClose();
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(
        typeof detail === "string"
          ? detail
          : Array.isArray(detail)
            ? detail.map((d) => d.msg).join(" · ")
            : "Failed to save quiz.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="md" scroll="paper">
      <DialogTitle>{isEdit ? "Edit quiz" : "New quiz"}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          {error && <Alert severity="error">{error}</Alert>}

          {/* ---------- Settings ---------- */}
          <TextField
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            fullWidth
            autoFocus
            slotProps={{ htmlInput: { maxLength: 120 } }}
          />
          <TextField
            label="Description / instructions (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            fullWidth
            multiline
            minRows={2}
            slotProps={{ htmlInput: { maxLength: 2000 } }}
          />
          <Stack sx={{ alignItems: { sm: "center" } }} direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField
              label="Time limit"
              type="number"
              value={timeLimit}
              onChange={(e) => setTimeLimit(e.target.value)}
              placeholder="No limit"
              slotProps={{ htmlInput: { min: 1, max: 300 }, input: { endAdornment: <InputAdornment position="end">min</InputAdornment> } }}
              helperText="Leave empty for no time limit"
              sx={{ minWidth: 170 }}
            />
            <TextField
              label="Max attempts"
              type="number"
              value={maxAttempts}
              onChange={(e) => setMaxAttempts(e.target.value)}
              slotProps={{ htmlInput: { min: 1, max: 10 } }}
              helperText="Best score counts"
              sx={{ minWidth: 150 }}
            />
            <FormControlLabel
              control={<Switch checked={showAnswers} onChange={(e) => setShowAnswers(e.target.checked)} />}
              label={
                <Stack>
                  <Typography sx={{ fontWeight: 600 }} variant="body2">
                    Show correct answers after submit
                  </Typography>
                  <Typography sx={{ color: "text.secondary" }} variant="caption">
                    {showAnswers ? "Students can review right/wrong answers." : "Students see their score only."}
                  </Typography>
                </Stack>
              }
            />
          </Stack>

          <Divider />

          {/* ---------- Questions ---------- */}
          <Stack sx={{ justifyContent: "space-between", alignItems: "center" }} direction="row">
            <Typography variant="h6">
              Questions ({questions.length})
            </Typography>
            <Typography sx={{ color: "text.secondary" }} variant="body2">
              Total: {totalPoints} pts
            </Typography>
          </Stack>

          {locked && (
            <Alert severity="info" icon={<LockRoundedIcon />}>
              Students have already attempted this quiz, so questions are locked. You can still change
              the title, time limit, attempts, and answer visibility.
            </Alert>
          )}

          {questions.map((q, qi) => (
            <Paper key={q.key} variant="outlined" sx={{ p: 2.5 }}>
              <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", mb: 1.5 }}>
                <Typography sx={{ fontWeight: 600 }}>Question {qi + 1}</Typography>
                {!locked && (
                  <Tooltip title="Delete question">
                    <IconButton size="small" color="error" onClick={() => removeQuestion(q.key)}>
                      <DeleteOutlineRoundedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </Stack>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 1.5 }}>
                <TextField
                  label="Question text"
                  value={q.text}
                  onChange={(e) => updateQuestion(q.key, { text: e.target.value })}
                  fullWidth
                  multiline
                  disabled={locked}
                  slotProps={{ htmlInput: { maxLength: 1000 } }}
                />
                <TextField
                  label="Points"
                  type="number"
                  value={q.points}
                  onChange={(e) => updateQuestion(q.key, { points: e.target.value })}
                  disabled={locked}
                  slotProps={{ htmlInput: { min: 0.5, max: 100, step: 0.5 } }}
                  sx={{ width: { sm: 110 } }}
                />
              </Stack>

              <Typography sx={{ color: "text.secondary" }} variant="caption">
                Select the correct answer:
              </Typography>
              <Stack spacing={1} sx={{ mt: 0.5 }}>
                {q.options.map((opt, oi) => (
                  <Stack sx={{ alignItems: "center" }} key={oi} direction="row" spacing={1}>
                    <Radio
                      checked={q.correct_index === oi}
                      onChange={() => updateQuestion(q.key, { correct_index: oi })}
                      disabled={locked}
                      color="success"
                      size="small"
                    />
                    <TextField
                      value={opt}
                      onChange={(e) => updateOption(q.key, oi, e.target.value)}
                      placeholder={`Option ${oi + 1}`}
                      size="small"
                      fullWidth
                      disabled={locked}
                      slotProps={{ htmlInput: { maxLength: 300 } }}
                      sx={
                        q.correct_index === oi
                          ? { "& .MuiOutlinedInput-root": { bgcolor: "rgba(22,163,74,0.06)" } }
                          : undefined
                      }
                    />
                    {!locked && q.options.length > 2 && (
                      <IconButton size="small" onClick={() => removeOption(q.key, oi)}>
                        <CloseRoundedIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                ))}
              </Stack>
              {!locked && q.options.length < 6 && (
                <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => addOption(q.key)} sx={{ mt: 1 }}>
                  Add option
                </Button>
              )}
            </Paper>
          ))}

          {!locked && (
            <Box>
              <Stack direction="row" spacing={1}>
                <Button variant="outlined" startIcon={<AddRoundedIcon />} onClick={() => setQuestions((p) => [...p, blankMcq()])}>
                  Multiple choice
                </Button>
                <Button variant="outlined" startIcon={<RuleRoundedIcon />} onClick={() => setQuestions((p) => [...p, blankTrueFalse()])}>
                  True / False
                </Button>
              </Stack>
              {questions.length === 0 && (
                <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>
                  You can save a draft with no questions, but you need at least one to publish.
                </Typography>
              )}
            </Box>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Typography variant="caption" sx={{ color: "text.secondary", mr: "auto", pl: 2 }}>
          {isEdit ? "" : "The quiz is saved as a draft — publish it when you're ready."}
        </Typography>
        <Button onClick={handleClose} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={handleSave} variant="contained" disabled={saving}>
          {saving ? <CircularProgress size={20} color="inherit" /> : isEdit ? "Save changes" : "Save draft"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
