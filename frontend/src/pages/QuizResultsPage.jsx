/**
 * QuizResultsPage — URL: /quizzes/:quizId/results
 *
 * Instructor (owner): summary stats + table of every attempt; click "View"
 *                     to see exactly what a student chose.
 * Student:            list of their own attempts, best score, and a review
 *                     of each attempt (answers shown only if allowed).
 */

import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import VisibilityRoundedIcon from "@mui/icons-material/VisibilityRounded";

import {
  fmtPoints,
  getAttempt,
  getQuiz,
  listMyAttempts,
  listQuizAttempts,
  scoreColor,
} from "../api/quizzes";
import AttemptReview from "../components/AttemptReview";
import StatCard from "../components/StatCard";
import GroupsRoundedIcon from "@mui/icons-material/GroupsRounded";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import EmojiEventsRoundedIcon from "@mui/icons-material/EmojiEventsRounded";
import { BackLink, PageSkeleton } from "../components/ui";

const STATUS_CHIP = {
  submitted: { label: "Submitted", color: "success" },
  expired: { label: "Time expired", color: "error" },
  in_progress: { label: "In progress", color: "warning" },
};

export default function QuizResultsPage() {
  const { quizId } = useParams();
  const navigate = useNavigate();

  const [quiz, setQuiz] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [viewing, setViewing] = useState(null); // attempt detail (instructor)

  // The backend only fills attempt_count for the owner/admin.
  const isOwnerView = quiz?.attempt_count != null;

  useEffect(() => {
    async function load() {
      try {
        const q = await getQuiz(quizId);
        setQuiz(q);
        const list = q.attempt_count != null ? await listQuizAttempts(quizId) : await listMyAttempts(quizId);
        setAttempts(list);
      } catch (err) {
        const d = err.response?.data?.detail;
        setError(typeof d === "string" ? d : "Could not load results.");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [quizId]);

  // ---------- instructor stats: best score per student ----------
  const stats = useMemo(() => {
    const best = {};
    for (const a of attempts) {
      if (a.status === "in_progress" || a.score == null) continue;
      best[a.student_id] = Math.max(best[a.student_id] ?? -1, a.score);
    }
    const scores = Object.values(best);
    return {
      students: scores.length,
      average: scores.length ? scores.reduce((s, v) => s + v, 0) / scores.length : null,
      highest: scores.length ? Math.max(...scores) : null,
    };
  }, [attempts]);

  const myBest = useMemo(() => {
    const s = attempts.filter((a) => a.score != null).map((a) => a.score);
    return s.length ? Math.max(...s) : null;
  }, [attempts]);

  async function openAttempt(a) {
    try {
      setViewing(await getAttempt(a.id));
    } catch {
      /* ignore */
    }
  }

  if (loading) {
    return (
      <PageSkeleton variant="detail" />
    );
  }

  if (error) {
    return (
      <Box>
        <BackLink onClick={() => navigate(-1)}>Back</BackLink>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  }

  const total = quiz.total_points;

  return (
    <Box>
      <BackLink onClick={() => navigate(`/courses/${quiz.course_id}`)}>Back to course</BackLink>

      <Typography variant="h4" gutterBottom>
        {quiz.title}
      </Typography>
      <Typography sx={{ color: "text.secondary", mb: 3 }}>
        {isOwnerView ? "Results for all students" : "Your attempts"} · {quiz.question_count} questions ·{" "}
        {fmtPoints(total)} points
      </Typography>

      {/* ================= INSTRUCTOR VIEW ================= */}
      {isOwnerView && (
        <>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr 1fr" },
              gap: 2.5,
              mb: 3,
            }}
          >
            <StatCard icon={<GroupsRoundedIcon />} label="Students attempted" value={stats.students} color="primary" />
            <StatCard
              icon={<TrendingUpRoundedIcon />}
              label="Average best score"
              value={stats.average == null ? "–" : `${fmtPoints(stats.average)}/${fmtPoints(total)}`}
              color="info"
            />
            <StatCard
              icon={<EmojiEventsRoundedIcon />}
              label="Highest score"
              value={stats.highest == null ? "–" : `${fmtPoints(stats.highest)}/${fmtPoints(total)}`}
              color="success"
            />
          </Box>

          {attempts.length === 0 ? (
            <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
              <Typography sx={{ color: "text.secondary" }}>
                {quiz.is_published ? "No students have attempted this quiz yet." : "This quiz is still a draft — publish it so students can take it."}
              </Typography>
            </Paper>
          ) : (
            <Paper variant="outlined" sx={{ overflow: "hidden" }}>
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ fontWeight: 600 }}>Student</TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>Attempt</TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>Status</TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>Score</TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>Submitted</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600 }}>
                        Details
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {attempts.map((a) => {
                      const st = STATUS_CHIP[a.status];
                      return (
                        <TableRow key={a.id} hover>
                          <TableCell>
                            <Typography sx={{ fontWeight: 500 }} variant="body2">
                              {a.student_name || "Unknown"}
                            </Typography>
                            <Typography sx={{ color: "text.secondary" }} variant="caption">
                              {a.student_email}
                            </Typography>
                          </TableCell>
                          <TableCell>#{a.attempt_number}</TableCell>
                          <TableCell>
                            <Chip size="small" color={st.color} label={st.label} />
                          </TableCell>
                          <TableCell>
                            {a.score == null ? (
                              "–"
                            ) : (
                              <Chip
                                size="small"
                                color={scoreColor(a.score, a.max_score)}
                                label={`${fmtPoints(a.score)}/${fmtPoints(a.max_score)}`}
                              />
                            )}
                          </TableCell>
                          <TableCell>
                            <Typography sx={{ color: "text.secondary" }} variant="caption">
                              {a.submitted_at ? new Date(a.submitted_at).toLocaleString() : "–"}
                            </Typography>
                          </TableCell>
                          <TableCell align="right">
                            {a.status !== "in_progress" && (
                              <IconButton onClick={() => openAttempt(a)}>
                                <VisibilityRoundedIcon />
                              </IconButton>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </Paper>
          )}

          <Dialog open={Boolean(viewing)} onClose={() => setViewing(null)} fullWidth maxWidth="md" scroll="paper">
            <DialogTitle>
              <Stack sx={{ justifyContent: "space-between", alignItems: "center" }} direction="row">
                <Box>
                  {viewing?.student_name} — attempt #{viewing?.attempt_number}
                  {viewing?.score != null && (
                    <Typography sx={{ color: "text.secondary" }} variant="body2">
                      Score {fmtPoints(viewing.score)}/{fmtPoints(viewing.max_score)}
                    </Typography>
                  )}
                </Box>
                <IconButton onClick={() => setViewing(null)}>
                  <CloseRoundedIcon />
                </IconButton>
              </Stack>
            </DialogTitle>
            <DialogContent dividers>
              {viewing?.status === "expired" ? (
                <Alert severity="warning">The time limit ran out before this attempt was submitted.</Alert>
              ) : (
                <AttemptReview results={viewing?.results || []} />
              )}
            </DialogContent>
          </Dialog>
        </>
      )}

      {/* ================= STUDENT VIEW ================= */}
      {!isOwnerView && (
        <>
          {myBest != null && (
            <Paper variant="outlined" sx={{ p: 3, mb: 3, textAlign: "center" }}>
              <Typography sx={{ color: "text.secondary" }} variant="overline">
                Best score (this is the one that counts)
              </Typography>
              <Typography sx={{ fontWeight: 700, color: `${scoreColor(myBest, total)}.main` }} variant="h3">
                {fmtPoints(myBest)}
                <Typography sx={{ color: "text.secondary" }} component="span" variant="h5">
                  {" "}/ {fmtPoints(total)}
                </Typography>
              </Typography>
              <Typography sx={{ color: "text.secondary" }} variant="caption">
                Attempts used: {quiz.attempts_used}/{quiz.max_attempts}
              </Typography>
            </Paper>
          )}

          {attempts.length === 0 ? (
            <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
              <Typography sx={{ color: "text.secondary" }}>You haven't attempted this quiz yet.</Typography>
            </Paper>
          ) : (
            attempts.map((a) => {
              const st = STATUS_CHIP[a.status];
              return (
                <Accordion key={a.id} disableGutters variant="outlined" sx={{ mb: 1.5, "&:before": { display: "none" } }}>
                  <AccordionSummary expandIcon={<ExpandMoreRoundedIcon />}>
                    <Stack sx={{ alignItems: "center", flexWrap: "wrap" }} direction="row" spacing={1.5} useFlexGap>
                      <Typography sx={{ fontWeight: 600 }}>Attempt #{a.attempt_number}</Typography>
                      <Chip size="small" color={st.color} label={st.label} />
                      {a.score != null && (
                        <Chip
                          size="small"
                          color={scoreColor(a.score, a.max_score)}
                          label={`${fmtPoints(a.score)}/${fmtPoints(a.max_score)}`}
                        />
                      )}
                      {a.submitted_at && (
                        <Typography sx={{ color: "text.secondary" }} variant="caption">
                          {new Date(a.submitted_at).toLocaleString()}
                        </Typography>
                      )}
                    </Stack>
                  </AccordionSummary>
                  <AccordionDetails>
                    {a.status === "expired" ? (
                      <Alert severity="warning">The time limit ran out before you submitted.</Alert>
                    ) : a.status === "in_progress" ? (
                      <Button variant="contained" onClick={() => navigate(`/quizzes/${quizId}/take`)}>
                        Resume this attempt
                      </Button>
                    ) : (
                      <AttemptReview results={a.results || []} />
                    )}
                  </AccordionDetails>
                </Accordion>
              );
            })
          )}
        </>
      )}
    </Box>
  );
}
