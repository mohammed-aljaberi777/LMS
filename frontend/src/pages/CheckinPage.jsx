/**
 * CheckinPage — URL: /checkin/:sessionId?t=<token>  (what the QR opens on the student's phone)
 * Logged-in students are checked in straight away; the result is shown big and clear.
 */

import { useEffect, useRef, useState } from "react";
import { Link as RouterLink, useParams, useSearchParams } from "react-router-dom";
import { Box, Button, CircularProgress, Paper, Stack, Typography } from "@mui/material";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ErrorRoundedIcon from "@mui/icons-material/ErrorRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";

import { checkIn } from "../api/attendance";
import { apiError } from "../api/gradebooks";

export default function CheckinPage() {
  const { sessionId } = useParams();
  const [params] = useSearchParams();
  const [result, setResult] = useState(null);
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return;   // React dev mode runs effects twice — check in once
    sent.current = true;
    checkIn(sessionId, { token: params.get("t") })
      .then((r) => setResult({ ok: true, ...r }))
      .catch((err) => setResult({ ok: false, message: apiError(err, "Check-in failed.") }));
  }, [sessionId, params]);

  const Icon = !result ? null : !result.ok ? ErrorRoundedIcon : result.status === "late" ? ScheduleRoundedIcon : CheckCircleRoundedIcon;
  const color = !result ? "primary" : !result.ok ? "error" : result.status === "late" ? "warning" : "success";

  return (
    <Box sx={{ display: "grid", placeItems: "center", minHeight: "60vh" }}>
      <Paper sx={{ p: 5, textAlign: "center", maxWidth: 420 }}>
        {!result ? (
          <Stack spacing={2} sx={{ alignItems: "center" }}><CircularProgress /><Typography>Checking you in…</Typography></Stack>
        ) : (
          <Stack spacing={2} sx={{ alignItems: "center" }}>
            <Icon color={color} sx={{ fontSize: 72 }} />
            <Typography variant="h6">{result.message}</Typography>
            {!result.ok && <Typography variant="body2" sx={{ color: "text.secondary" }}>Scan the code on the screen again, or type the 6-digit code on your Attendance page.</Typography>}
            <Button component={RouterLink} to="/attendance">My attendance</Button>
          </Stack>
        )}
      </Paper>
    </Box>
  );
}
