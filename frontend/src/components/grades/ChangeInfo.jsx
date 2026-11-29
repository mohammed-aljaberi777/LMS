/**
 * ChangeInfo — small ⓘ icon shown next to a mark (or result) that was changed
 * AFTER students could already see it. Hover → the full history.
 *
 * Props:
 *   history  [{ old_value, new_value, reason, changed_at, actor_name?, actor_role }]  newest first
 *   size     icon size in px (default 16)
 *   label    what changed, e.g. "Midterm" or "Result" (optional, for the tooltip title)
 */

import { Box, Divider, Stack, Tooltip, Typography } from "@mui/material";
import HistoryRoundedIcon from "@mui/icons-material/HistoryRounded";

const ROLE = { instructor: "Instructor", admin: "Admin" };
const show = (v) => (v == null || v === "" ? "empty" : v);

export default function ChangeInfo({ history, size = 16, label }) {
  if (!history?.length) return null;

  const content = (
    <Box sx={{ py: 0.5, maxWidth: 300 }}>
      <Typography variant="caption" sx={{ fontWeight: 700, display: "block", mb: 0.75 }}>
        {label ? `${label} was changed` : "Changed"} {history.length > 1 ? `${history.length} times` : ""}
      </Typography>
      <Stack spacing={1} divider={<Divider flexItem sx={{ borderColor: "rgba(255,255,255,.15)" }} />}>
        {history.map((h, i) => (
          <Box key={i}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {show(h.old_value)} → {show(h.new_value)}
            </Typography>
            {h.reason && (
              <Typography variant="caption" sx={{ display: "block" }}>
                Reason: {h.reason}
              </Typography>
            )}
            <Typography variant="caption" sx={{ display: "block", opacity: 0.75 }}>
              {new Date(h.changed_at).toLocaleString()} · {h.actor_name ? `${h.actor_name} (${ROLE[h.actor_role] ?? h.actor_role})` : ROLE[h.actor_role] ?? "Staff"}
            </Typography>
          </Box>
        ))}
      </Stack>
    </Box>
  );

  return (
    <Tooltip title={content} arrow placement="top">
      <HistoryRoundedIcon
        tabIndex={0}
        aria-label={`${label ?? "Mark"} change history`}
        sx={{ fontSize: size, color: "info.main", cursor: "help", verticalAlign: "middle", outline: "none" }}
      />
    </Tooltip>
  );
}
