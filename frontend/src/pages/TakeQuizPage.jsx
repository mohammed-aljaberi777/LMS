/**
 * TakeQuizPage — URL: /quizzes/:quizId/take
 *
 * Flow:
 *   1. POST /quizzes/{id}/start → attempt + questions (no answers!) + deadline
 *      (a refresh resumes the same attempt).
 *   2. Student answers; sticky header shows progress + countdown.
 *   3. Submit (or auto-submit when the timer hits 0) → server grades → result screen.
 *
 * The countdown is synced with the server clock (server_now) so a wrong
 * laptop clock can't give extra time. The server enforces the deadline anyway.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  FormControlLabel,
  LinearProgress,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  Typography,
} from "@mui/material";
import TimerRoundedIcon from "@mui/icons-material/TimerRounded";
import SendRoundedIcon from "@mui/icons-material/SendRounded";
import EmojiEventsRoundedIcon from "@mui/icons-material/EmojiEventsRounded";

import { fmtPoints, getQuiz, scoreColor, startQuiz, submitAttempt } from "../api/quizzes";
import AttemptReview from "../components/AttemptReview";
import { BackLink, PageSkeleton } from "../components/ui";

function formatClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function TakeQuizPage() {
  const { quizId } = useParams();
  const navigate = useNavigate();

  const [quiz, setQuiz] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [answers, setAnswers] = useState({});
  const [remainingMs, setRemainingMs] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  const clockOffsetRef = useRef(0);   // serverTime - localTime
  const submittedRef = useRef(false); // guards against double submit

  // ---------- start / resume ----------
  useEffect(() => {
    async function init() {
      try {
        const [q, a] = await Promise.all([getQuiz(quizId), startQuiz(quizId)]);
        setQuiz(q);
        setAttempt(a);
        clockOffsetRef.current = new Date(a.server_now).getTime() - Date.now();
      } catch (err) {
        const d = err.response?.data?.detail;
        setError(typeof d === "string" ? d : "Could not start this quiz.");
      } finally {
        setLoading(false);
      }
    }
    init();
  }, [quizId]);

  // ---------- submit ----------
  const doSubmit = useCallback(
    async (auto = false) => {
      if (!attempt || submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      try {
        const res = await submitAttempt(attempt.attempt_id, answers);
        setResult({ ...res, auto });
      } catch (err) {
        const d = err.response?.data?.detail;
        setError(typeof d === "string" ? d : "Submission failed.");
      } finally {
        setSubmitting(false);
      }
    },
    [attempt, answers],
  );

  // ---------- countdown ----------
  useEffect(() => {
    if (!attempt?.deadline || result) return undefined;
    const deadline = new Date(attempt.deadline).getTime();
    const tick = () => setRemainingMs(deadline - (Date.now() + clockOffsetRef.current));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [attempt, result]);

  // Auto-submit at 0.
  useEffect(() => {
    if (remainingMs !== null && remainingMs <= 0 && !submittedRef.current && !result) {
      doSubmit(true);
    }
  }, [remainingMs, result, doSubmit]);

  // Warn before closing the tab mid-quiz.
  useEffect(() => {
    if (!attempt || result) return undefined;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [attempt, result]);

  const questions = attempt?.questions ?? [];
  const answeredCount = useMemo(
    () => questions.filter((q) => answers[q.id] !== undefined).length,
    [questions, answers],
  );

  function handleManualSubmit() {
    const unanswered = questions.length - answeredCount;
    const msg =
      unanswered > 0
        ? `You have ${unanswered} unanswered question${unanswered === 1 ? "" : "s"}. Submit anyway?`
        : "Submit your answers? You can't change them afterwards.";
    if (window.confirm(msg)) doSubmit(false);
  }

  const backToCourse = () => (quiz ? navigate(`/courses/${quiz.course_id}`) : navigate(-1));

  // ---------- render states ----------
  if (loading) {
    return (
      <PageSkeleton variant="detail" />
    );
  }

  if (error && !result) {
    return (
      <Box>
        <BackLink onClick={backToCourse}>Back to course</BackLink>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  }

  // ---------- result screen ----------
  if (result) {
    const color = scoreColor(result.score, result.max_score);
    const pct = result.max_score ? Math.round((result.score / result.max_score) * 100) : 0;
    return (
      <Box sx={{ maxWidth: 820, mx: "auto" }}>
        <Paper sx={{ p: { xs: 2.5, sm: 4 }, textAlign: "center", mb: 3 }}>
          <EmojiEventsRoundedIcon sx={{ fontSize: 52, color: `${color}.main` }} />
          <Typography variant="h5" sx={{ mt: 1 }}>
            {result.auto ? "Time's up — your answers were submitted" : "Quiz submitted!"}
          </Typography>
          <Typography variant="h2" sx={{ fontWeight: 700, color: `${color}.main`, mt: 1 }}>
            {fmtPoints(result.score)}
            <Typography sx={{ color: "text.secondary" }} component="span" variant="h4">
              {" "}/ {fmtPoints(result.max_score)}
            </Typography>
          </Typography>
          <Typography sx={{ color: "text.secondary" }}>
            {pct}% · Attempt {result.attempt_number} of {attempt.max_attempts}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ justifyContent: "center", mt: 3 }}>
            <Button variant="outlined" onClick={backToCourse}>
              Back to course
            </Button>
            <Button variant="contained" onClick={() => navigate(`/quizzes/${quizId}/results`)}>
              All my attempts
            </Button>
          </Stack>
        </Paper>

        {result.results && (
          <>
            <Typography variant="h6" sx={{ mb: 2 }}>
              Review
            </Typography>
            <AttemptReview results={result.results} />
          </>
        )}
      </Box>
    );
  }

  // ---------- taking the quiz ----------
  const lowTime = remainingMs !== null && remainingMs < 60_000;

  return (
    <Box sx={{ maxWidth: 820, mx: "auto" }}>
      {/* Sticky header: title, progress, timer */}
      <Paper
        sx={{
          p: 2.5,
          mb: 3,
          position: "sticky",
          top: 72,
          zIndex: 5,
          borderBottom: 3,
          borderBottomColor: lowTime ? "error.main" : "primary.main",
        }}
      >
        <Stack sx={{ justifyContent: "space-between", alignItems: "center" }} direction="row" spacing={2}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h6" noWrap>
              {attempt.quiz_title}
            </Typography>
            <Typography sx={{ color: "text.secondary" }} variant="caption">
              Attempt {attempt.attempt_number} of {attempt.max_attempts} · {answeredCount}/{questions.length} answered
            </Typography>
          </Box>
          {remainingMs !== null ? (
            <Chip
              icon={<TimerRoundedIcon />}
              label={formatClock(remainingMs)}
              color={lowTime ? "error" : "primary"}
              sx={{ fontSize: 18, fontWeight: 700, height: 40, px: 1, fontVariantNumeric: "tabular-nums" }}
            />
          ) : (
            <Chip label="No time limit" variant="outlined" />
          )}
        </Stack>
        <LinearProgress
          variant="determinate"
          value={questions.length ? (answeredCount / questions.length) * 100 : 0}
          sx={{ mt: 1.5, height: 6, borderRadius: 3 }}
        />
      </Paper>

      {quiz?.description && (
        <Alert severity="info" sx={{ mb: 3 }}>
          {quiz.description}
        </Alert>
      )}

      <Stack spacing={2}>
        {questions.map((q, i) => (
          <Paper key={q.id} variant="outlined" sx={{ p: 3 }}>
            <Stack direction="row" spacing={2} sx={{ justifyContent: "space-between", mb: 1.5 }}>
              <Typography sx={{ fontWeight: 600 }}>
                {i + 1}. {q.text}
              </Typography>
              <Chip size="small" variant="outlined" label={`${fmtPoints(q.points)} pt${q.points === 1 ? "" : "s"}`} />
            </Stack>
            <RadioGroup
              value={answers[q.id] ?? ""}
              onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: Number(e.target.value) }))}
            >
              {q.options.map((opt, idx) => (
                <FormControlLabel
                  key={idx}
                  value={idx}
                  control={<Radio />}
                  label={opt}
                  sx={{
                    mx: 0,
                    mb: 0.5,
                    px: 1,
                    borderRadius: 1.5,
                    "&:hover": { bgcolor: "action.hover" },
                  }}
                />
              ))}
            </RadioGroup>
          </Paper>
        ))}
      </Stack>

      <Stack direction="row" sx={{ justifyContent: "flex-end", mt: 3, mb: 4 }}>
        <Button
          variant="contained"
          size="large"
          endIcon={submitting ? null : <SendRoundedIcon />}
          onClick={handleManualSubmit}
          disabled={submitting}
        >
          {submitting ? <CircularProgress size={22} color="inherit" /> : "Submit quiz"}
        </Button>
      </Stack>
    </Box>
  );
}
