/**
 * CheckinScreenPage — URL: /checkin-screen/:sessionId (teacher, shown on the projector)
 *
 * A big QR code + a 6-digit code that BOTH change every 15 seconds.
 * Students scan the QR (opens /checkin/:id?t=…) or type the code on their attendance page.
 * Live counter "37 / 42 checked in". "Close check-in" → everyone else is absent.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Alert, Box, Button, Chip, LinearProgress, Paper, Stack, Typography } from "@mui/material";
import StopCircleRoundedIcon from "@mui/icons-material/StopCircleRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import QRCode from "qrcode";

import { closeCheckin, getCheckin, openCheckin } from "../api/attendance";
import { apiError } from "../api/gradebooks";
import { BackLink } from "../components/ui";

export default function CheckinScreenPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const [st, setSt] = useState(null);
  const [qr, setQr] = useState(null);
  const [error, setError] = useState(null);
  const [left, setLeft] = useState(0);
  const timer = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const s = await getCheckin(sessionId);
      setSt(s);
      setLeft(s.seconds_left);
      if (s.open && s.token) {
        const url = `${window.location.origin}/checkin/${sessionId}?t=${s.token}`;
        setQr(await QRCode.toDataURL(url, { width: 520, margin: 1 }));
      } else {
        setQr(null);
      }
    } catch (err) {
      setError(apiError(err, "Could not load check-in."));
    }
  }, [sessionId]);

  // refresh exactly when the code changes, and every few seconds for the counter
  useEffect(() => {
    refresh();
    const poll = setInterval(refresh, 3000);
    return () => clearInterval(poll);
  }, [refresh]);
  useEffect(() => {
    clearInterval(timer.current);
    timer.current = setInterval(() => setLeft((x) => Math.max(0, x - 1)), 1000);
    return () => clearInterval(timer.current);
  }, [st?.token]);

  async function start() {
    try {
      await openCheckin(sessionId);
      await refresh();
    } catch (err) {
      setError(apiError(err, "Could not open check-in."));
    }
  }
  async function stop() {
    if (!window.confirm("Close check-in? Students who didn't check in are marked absent (you can still fix them in the register).")) return;
    await closeCheckin(sessionId);
    await refresh();
  }

  return (
    <Box>
      <BackLink onClick={() => navigate(-1)}>Back to the register</BackLink>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {st && (
        <Paper sx={{ p: { xs: 2, md: 4 }, textAlign: "center" }}>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>{st.title}</Typography>
          <Typography sx={{ color: "text.secondary", mb: 2 }}>Scan the QR with your phone — or type the code on your Attendance page.</Typography>

          {st.open ? (
            <Stack spacing={2} sx={{ alignItems: "center" }}>
              {qr && <Box component="img" src={qr} alt="Check-in QR" sx={{ width: { xs: 260, md: 420 }, maxWidth: "100%", bgcolor: "#fff", p: 1.5, borderRadius: 2 }} />}
              <Typography sx={{ fontFamily: "monospace", fontSize: { xs: 44, md: 72 }, fontWeight: 800, letterSpacing: 10 }}>{st.code}</Typography>
              <Box sx={{ width: 320 }}>
                <LinearProgress variant="determinate" value={(left / st.rotate_every) * 100} sx={{ height: 6, borderRadius: 3 }} />
                <Typography variant="caption" sx={{ color: "text.secondary" }}>New code in {left}s — a photo sent to a friend stops working.</Typography>
              </Box>
              <Chip color="success" sx={{ fontSize: 18, py: 2.5, px: 1 }} label={`${st.checked_in} / ${st.enrolled} checked in`} />
              <Button color="error" variant="contained" size="large" startIcon={<StopCircleRoundedIcon />} onClick={stop}>Close check-in</Button>
            </Stack>
          ) : (
            <Stack spacing={2} sx={{ alignItems: "center", py: 4 }}>
              <Typography>{st.checked_in ? `Check-in is closed · ${st.checked_in} / ${st.enrolled} checked in.` : "Check-in hasn't started."}</Typography>
              <Button variant="contained" size="large" startIcon={<PlayArrowRoundedIcon />} onClick={start}>
                {st.checked_in ? "Open again" : "Start check-in"}
              </Button>
            </Stack>
          )}

          {st.names.length > 0 && (
            <Typography variant="body2" sx={{ color: "text.secondary", mt: 3 }}>Latest: {st.names.slice(0, 12).join(", ")}</Typography>
          )}
        </Paper>
      )}
    </Box>
  );
}
