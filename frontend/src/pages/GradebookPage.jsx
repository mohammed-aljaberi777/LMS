/**
 * GradebookPage — URL: /courses/:courseId/grades   (teacher view)
 *
 * Tabs grow step by step:
 *   Step 2: Configuration
 *   Step 3: Grade Entry
 *   Step 5: Review & Publish
 *   Phase 2: Analytics       Phase 3: History
 */

import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Alert, Box, Chip, Paper, Stack, Tab, Tabs } from "@mui/material";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import TableChartRoundedIcon from "@mui/icons-material/TableChartRounded";
import FactCheckRoundedIcon from "@mui/icons-material/FactCheckRounded";
import InsightsRoundedIcon from "@mui/icons-material/InsightsRounded";

import { GRADEBOOK_STATUS, apiError, getGradebookConfig } from "../api/gradebooks";
import { BackLink, PageHeader, PageSkeleton } from "../components/ui";
import GradebookConfigTab from "../components/grades/GradebookConfigTab";
import GradeEntryTab from "../components/grades/GradeEntryTab";
import ReviewPublishTab from "../components/grades/ReviewPublishTab";
import AnalyticsTab from "../components/grades/AnalyticsTab";

const TABS = [
  { value: "config", label: "Configuration", Icon: TuneRoundedIcon },
  { value: "entry", label: "Grade Entry", Icon: TableChartRoundedIcon },
  { value: "analytics", label: "Analytics", Icon: InsightsRoundedIcon },
  { value: "review", label: "Review & Publish", Icon: FactCheckRoundedIcon },
];

export default function GradebookPage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const [config, setConfig] = useState(null);
  const [tab, setTab] = useState(null); // decided after the first load
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [entryDirty, setEntryDirty] = useState(false);
  const [version, setVersion] = useState(0); // bumped when another tab changes data

  const load = useCallback(async () => {
    try {
      const cfg = await getGradebookConfig(courseId);
      setConfig(cfg);
      // Open on Grade Entry once the course is set up; otherwise on Configuration.
      setTab((t) => t ?? (cfg.status === "not_configured" ? "config" : "entry"));
      setError(null);
    } catch (err) {
      setError(apiError(err, "Could not load this gradebook."));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    load();
  }, [load]);

  // Called by a tab after it changed something the other tabs show.
  // After publishing we also reload the config (status → Published, locked).
  const handleChanged = useCallback(
    (statusChanged = false) => {
      setVersion((v) => v + 1);
      if (statusChanged) load();
    },
    [load],
  );

  if (loading) return <PageSkeleton variant="detail" />;
  if (error && !config)
    return (
      <Box>
        <BackLink onClick={() => navigate("/grades")}>Grades</BackLink>
        <Alert severity="error" sx={{ mt: 2 }}>
          {error}
        </Alert>
      </Box>
    );

  const st = GRADEBOOK_STATUS[config.status];

  return (
    <Box>
      <BackLink onClick={() => navigate("/grades")}>Grades</BackLink>
      <PageHeader
        eyebrow="Gradebook"
        title={config.course_title}
        description={`${config.student_count} enrolled student${config.student_count === 1 ? "" : "s"}`}
        actions={<Chip label={st.label} color={st.color} variant={config.status === "not_configured" ? "outlined" : "filled"} />}
        sx={{ mt: 2 }}
      />

      <Paper variant="outlined" sx={{ mb: 3, px: 1 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" allowScrollButtonsMobile>
          {TABS.map(({ value, label, Icon }) => (
            <Tab key={value} value={value} label={label} icon={<Icon fontSize="small" />} iconPosition="start" sx={{ minHeight: 52 }} />
          ))}
        </Tabs>
      </Paper>

      {/* Tabs stay mounted (just hidden) so unsaved edits survive switching tabs. */}
      <Stack spacing={3} sx={{ display: tab === "config" ? "flex" : "none" }}>
        <GradebookConfigTab courseId={courseId} config={config} onSaved={setConfig} />
      </Stack>
      <Stack spacing={2} sx={{ display: tab === "entry" ? "flex" : "none" }}>
        <GradeEntryTab
          courseId={courseId}
          configVersion={`${config.updated_at ?? "none"}|${config.status}|${version}`}
          onGoToConfig={() => setTab("config")}
          onDirtyChange={setEntryDirty}
          onChanged={() => setVersion((v) => v + 1)}
        />
      </Stack>
      <Stack spacing={3} sx={{ display: tab === "analytics" ? "flex" : "none" }}>
        <AnalyticsTab courseId={courseId} active={tab === "analytics"} version={version} />
      </Stack>
      <Stack spacing={3} sx={{ display: tab === "review" ? "flex" : "none" }}>
        <ReviewPublishTab
          courseId={courseId}
          active={tab === "review"}
          version={version}
          entryDirty={entryDirty}
          onChanged={handleChanged}
          onGoToEntry={() => setTab("entry")}
        />
      </Stack>
    </Box>
  );
}
