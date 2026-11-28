/**
 * AttemptReview — question-by-question breakdown of a quiz attempt.
 *
 * Props:
 *  - results: QuestionResult[] from the API
 *
 * If the instructor disabled "show answers", correct_index / is_correct come
 * back as null and we only show what the student picked.
 */

import { Box, Chip, Paper, Stack, Typography } from "@mui/material";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import CancelRoundedIcon from "@mui/icons-material/CancelRounded";
import RadioButtonCheckedRoundedIcon from "@mui/icons-material/RadioButtonCheckedRounded";
import RadioButtonUncheckedRoundedIcon from "@mui/icons-material/RadioButtonUncheckedRounded";

import { fmtPoints } from "../api/quizzes";

export default function AttemptReview({ results = [] }) {
  if (results.length === 0) return null;
  const revealed = results.some((r) => r.correct_index != null);

  return (
    <Stack spacing={2}>
      {!revealed && (
        <Typography sx={{ color: "text.secondary" }} variant="body2">
          Your instructor has chosen not to show the correct answers for this quiz.
        </Typography>
      )}

      {results.map((r, i) => {
        const unanswered = r.chosen_index == null;
        return (
          <Paper
            key={r.question_id}
            variant="outlined"
            sx={{
              p: 2.5,
              borderLeft: 4,
              borderLeftColor: !revealed
                ? "divider"
                : r.is_correct
                  ? "success.main"
                  : "error.main",
            }}
          >
            <Stack direction="row" spacing={2} sx={{ justifyContent: "space-between", alignItems: "flex-start", mb: 1.5 }}>
              <Typography sx={{ fontWeight: 600 }}>
                {i + 1}. {r.text}
              </Typography>
              {revealed ? (
                <Chip
                  size="small"
                  color={r.is_correct ? "success" : "error"}
                  label={`${fmtPoints(r.earned)}/${fmtPoints(r.points)}`}
                />
              ) : (
                <Chip size="small" variant="outlined" label={`${fmtPoints(r.points)} pts`} />
              )}
            </Stack>

            <Stack spacing={0.75}>
              {r.options.map((opt, idx) => {
                const chosen = r.chosen_index === idx;
                const correct = revealed && r.correct_index === idx;
                const wrongChoice = revealed && chosen && !correct;

                let Icon = chosen ? RadioButtonCheckedRoundedIcon : RadioButtonUncheckedRoundedIcon;
                let color = chosen ? "primary.main" : "text.disabled";
                if (correct) {
                  Icon = CheckCircleRoundedIcon;
                  color = "success.main";
                } else if (wrongChoice) {
                  Icon = CancelRoundedIcon;
                  color = "error.main";
                }

                return (
                  <Box
                    key={idx}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      px: 1.5,
                      py: 0.75,
                      borderRadius: 1.5,
                      bgcolor: correct
                        ? "rgba(22,163,74,0.08)"
                        : wrongChoice
                          ? "rgba(220,38,38,0.08)"
                          : "transparent",
                    }}
                  >
                    <Icon fontSize="small" sx={{ color }} />
                    <Typography sx={{ fontWeight: chosen || correct ? 600 : 400 }} variant="body2">
                      {opt}
                    </Typography>
                    {chosen && (
                      <Typography variant="caption" sx={{ color: "text.secondary", ml: "auto" }}>
                        Your answer
                      </Typography>
                    )}
                  </Box>
                );
              })}
            </Stack>

            {unanswered && (
              <Typography variant="caption" sx={{ color: "warning.main", display: "block", mt: 1 }}>
                Not answered
              </Typography>
            )}
          </Paper>
        );
      })}
    </Stack>
  );
}
