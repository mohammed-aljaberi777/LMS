/**
 * MyCourseGradesPage — URL: /my-grades/:courseId   (student)
 *
 *  - Result card: official letter + % after publishing; "pending" before; "I" if incomplete.
 *  - Breakdown: every assessment item with its weight; marks appear only for
 *    items the teacher has shown. Hidden items say so (no value is ever sent).
 *  - Tabs (before final results are published):
 *      Breakdown · Grade Simulator (Step 8) · What do I need? (Step 9)
 */

import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Alert, Box, Chip, LinearProgress, Paper, Stack, Tab, Tabs, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import HourglassTopRoundedIcon from "@mui/icons-material/HourglassTopRounded";
import VerifiedRoundedIcon from "@mui/icons-material/VerifiedRounded";
import ViewListRoundedIcon from "@mui/icons-material/ViewListRounded";
import GradingRoundedIcon from "@mui/icons-material/GradingRounded";
import ScienceRoundedIcon from "@mui/icons-material/ScienceRounded";
import FlagRoundedIcon from "@mui/icons-material/FlagRounded";

import { apiError, getMyCourseGrades } from "../api/gradebooks";
import { BackLink, EmptyState, PageHeader, PageSkeleton, Section } from "../components/ui";
import GradeSimulator from "../components/grades/GradeSimulator";
import ChangeInfo from "../components/grades/ChangeInfo";
import WhatDoINeed from "../components/grades/WhatDoINeed";

const fmt = (n) => (n == null ? "—" : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

function ResultCard({ data }) {
  const r = data.result;

  if (r?.incomplete)
    return (
      <Paper variant="outlined" sx={(t) => ({ p: 3, borderColor: "warning.main", bgcolor: alpha(t.palette.warning.main, 0.06) })}>
        <Stack direction="row" spacing={2.5} sx={{ alignItems: "center" }}>
          <Box sx={{ width: 72, height: 72, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: "warning.main", color: "warning.contrastText", fontSize: 32, fontWeight: 800 }}>
            I
          </Box>
          <Box>
            <Typography variant="h6">Incomplete</Typography>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Your result will be finalised later (for example after a make-up exam). Contact your instructor if you have questions.
            </Typography>
          </Box>
        </Stack>
      </Paper>
    );

  if (r?.letter) {
    const color = r.passed ? "primary" : "error";
    return (
      <Paper variant="outlined" sx={(t) => ({ p: 3, borderColor: `${color}.main`, bgcolor: alpha(t.palette[color].main, 0.05) })}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={3} sx={{ alignItems: { sm: "center" } }}>
          <Box sx={{ width: 88, height: 88, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: `${color}.main`, color: `${color}.contrastText`, fontSize: 36, fontWeight: 800, flexShrink: 0 }}>
            {r.letter}
          </Box>
          <Box sx={{ flexGrow: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "baseline" }}>
              <Typography variant="h3" sx={{ fontWeight: 800 }}>
                {fmt(r.final_percent)}%
              </Typography>
              <Chip size="small" label={r.passed ? "Pass" : "Fail"} color={color} />
            </Stack>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "text.secondary", mt: 0.5 }}>
              <VerifiedRoundedIcon sx={{ fontSize: 16 }} />
              <Typography variant="body2">
                Official result · published {r.published_at ? new Date(r.published_at).toLocaleDateString() : ""}
              </Typography>
            </Stack>
            {r.history?.length > 0 && (
              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", mt: 1 }}>
                <ChangeInfo history={r.history} label="Your result" />
                <Typography variant="body2" sx={{ color: "info.main" }}>
                  Corrected on {new Date(r.history[0].changed_at).toLocaleDateString()}: {r.history[0].old_value} → {r.history[0].new_value}
                  {r.history[0].reason ? ` · ${r.history[0].reason}` : ""}
                </Typography>
              </Stack>
            )}
          </Box>
        </Stack>
      </Paper>
    );
  }

  return (
    <Paper variant="outlined" sx={{ p: 3 }}>
      <Stack direction="row" spacing={2.5} sx={{ alignItems: "center" }}>
        <Box sx={{ width: 64, height: 64, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: "action.hover", color: "text.secondary", flexShrink: 0 }}>
          <HourglassTopRoundedIcon fontSize="large" />
        </Box>
        <Box>
          <Typography variant="h6">Final result not published yet</Typography>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            Your teacher has shared {data.visible_count} of {data.total_count} marks so far. Your final percentage and
            letter grade will appear here once final grades are published.
          </Typography>
        </Box>
      </Stack>
    </Paper>
  );
}

function ItemRow({ item, passMark }) {
  const pct = item.status === "graded" ? (item.value / item.max_score) * 100 : null;
  const contribution = item.status === "graded" ? (item.value / item.max_score) * item.weight : null;
  return (
    <Stack
      direction={{ xs: "column", sm: "row" }}
      spacing={{ xs: 1, sm: 2 }}
      sx={{ px: { xs: 2.5, sm: 3 }, py: 2, borderBottom: 1, borderColor: "divider", "&:last-child": { borderBottom: 0 }, alignItems: { sm: "center" } }}
    >
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", gap: 0.5 }}>
          <Typography variant="body1" sx={{ fontWeight: 600 }}>
            {item.name}
          </Typography>
          {item.category && <Chip size="small" variant="outlined" label={item.category} sx={{ height: 20, fontSize: 11 }} />}
        </Stack>
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          Worth {fmt(item.weight)}% of the course · out of {fmt(item.max_score)}
        </Typography>
      </Box>

      <Box sx={{ width: { sm: 240 }, flexShrink: 0 }}>
        {item.status === "graded" && (
          <>
            <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "baseline" }}>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                <Typography variant="body1" sx={{ fontWeight: 700 }}>
                  {fmt(item.value)} / {fmt(item.max_score)}
                </Typography>
                <ChangeInfo history={item.history} label={item.name} />
              </Stack>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                +{fmt(contribution)} of {fmt(item.weight)} pts
              </Typography>
            </Stack>
            <LinearProgress
              variant="determinate"
              value={pct}
              color={pct >= passMark ? "primary" : "error"}
              sx={{ height: 6, borderRadius: 3, mt: 0.75 }}
            />
          </>
        )}
        {item.status === "excused" && (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
            <Chip size="small" label="Excused" sx={{ fontWeight: 600 }} />
            <ChangeInfo history={item.history} label={item.name} />
          </Stack>
        )}
        {item.status === "not_graded" && (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            No mark recorded
          </Typography>
        )}
        {item.status === "hidden" && (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "text.disabled" }}>
            <LockRoundedIcon sx={{ fontSize: 16 }} />
            <Typography variant="body2">Not published yet</Typography>
          </Stack>
        )}
      </Box>
    </Stack>
  );
}

export default function MyCourseGradesPage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("breakdown");

  useEffect(() => {
    getMyCourseGrades(courseId)
      .then(setData)
      .catch((err) => setError(apiError(err, "Could not load your grades.")))
      .finally(() => setLoading(false));
  }, [courseId]);

  if (loading) return <PageSkeleton variant="detail" />;
  if (error)
    return (
      <Box>
        <BackLink onClick={() => navigate("/grades")}>My Grades</BackLink>
        <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>
      </Box>
    );

  const graded = data.items.filter((i) => i.status === "graded");
  const gradedWeight = graded.reduce((s, i) => s + i.weight, 0);
  const earned = graded.reduce((s, i) => s + (i.value / i.max_score) * i.weight, 0);

  return (
    <Box sx={{ maxWidth: 960 }}>
      <BackLink onClick={() => navigate("/grades")}>My Grades</BackLink>
      <PageHeader
        eyebrow="My grades"
        title={data.course_title}
        description={data.instructor_name ? `Instructor: ${data.instructor_name}` : null}
        sx={{ mt: 2 }}
      />

      {data.status === "not_configured" ? (
        <Paper variant="outlined">
          <EmptyState
            icon={GradingRoundedIcon}
            title="No grades yet"
            description="Your teacher hasn't set up grading for this course yet. Check back later."
          />
        </Paper>
      ) : (
        <Stack spacing={3}>
          {/* Planning tools only make sense before the official result exists. */}
          {!data.result && (
            <Paper variant="outlined" sx={{ px: 1 }}>
              <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" allowScrollButtonsMobile>
                <Tab value="breakdown" label="Breakdown" icon={<ViewListRoundedIcon fontSize="small" />} iconPosition="start" sx={{ minHeight: 52 }} />
                <Tab value="simulator" label="Grade Simulator" icon={<ScienceRoundedIcon fontSize="small" />} iconPosition="start" sx={{ minHeight: 52 }} />
                <Tab value="need" label="What do I need?" icon={<FlagRoundedIcon fontSize="small" />} iconPosition="start" sx={{ minHeight: 52 }} />
              </Tabs>
            </Paper>
          )}

          {tab === "simulator" && !data.result ? (
            <GradeSimulator data={data} />
          ) : tab === "need" && !data.result ? (
            <WhatDoINeed data={data} />
          ) : (
          <>
          <ResultCard data={data} />

          {!data.result && graded.length > 0 && (
            <Alert severity="info" variant="outlined">
              From the marks shared so far you've earned <strong>{fmt(earned)}</strong> of{" "}
              <strong>{fmt(gradedWeight)}</strong> weighted points ({fmt((earned / gradedWeight) * 100)}%). This is
              progress, not your final result.
            </Alert>
          )}

          <Section title="Assessment breakdown" icon={<ViewListRoundedIcon color="primary" />} flush>
            {data.items.map((item) => (
              <ItemRow key={item.id} item={item} passMark={data.pass_mark} />
            ))}
          </Section>

          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            Letter grades follow the university scale ({data.scale.map((e) => `${e.letter} ≥ ${fmt(e.min_percent)}%`).join(", ")}) ·
            pass mark {fmt(data.pass_mark)}%.
          </Typography>
          </>
          )}
        </Stack>
      )}
    </Box>
  );
}
