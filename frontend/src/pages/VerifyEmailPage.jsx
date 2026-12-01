/**
 * VerifyEmailPage — URL: /verify-email?email=...
 *
 * The user types the 6-digit code we emailed. On success the server returns a
 * token, so they're logged in straight away. "Send a new code" is limited to
 * once a minute (the server enforces it too).
 */

import { useEffect, useState } from "react";
import { Link as RouterLink, useSearchParams } from "react-router-dom";
import { Alert, Box, Button, CircularProgress, Link, Stack, TextField, Typography } from "@mui/material";
import MarkEmailUnreadRoundedIcon from "@mui/icons-material/MarkEmailUnreadRounded";
import TerminalRoundedIcon from "@mui/icons-material/TerminalRounded";

import AuthLayout from "../components/AuthLayout";
import { useAuth } from "../auth/AuthContext";
import { api } from "../api/client";

const COOLDOWN = 60;

export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const { verifyEmail, resendCode } = useAuth();
  const [email, setEmail] = useState(params.get("email") || "");
  const [code, setCode] = useState("");
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [wait, setWait] = useState(COOLDOWN); // a code was just sent when we arrive here
  const [devMode, setDevMode] = useState(false);

  useEffect(() => {
    api.get("/auth/config").then((r) => setDevMode(r.data.email_dev_mode)).catch(() => {});
  }, []);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  async function submit(e) {
    e?.preventDefault();
    setError(null);
    setInfo(null);
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from the email.");
      return;
    }
    setSubmitting(true);
    try {
      await verifyEmail(email.trim(), code); // logs in and opens the dashboard
    } catch (err) {
      const d = err.response?.data?.detail;
      setError(typeof d === "string" ? d : "That code didn't work. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function resend() {
    setError(null);
    try {
      const r = await resendCode(email.trim());
      setInfo(r.message);
      setWait(COOLDOWN);
      setCode("");
    } catch {
      setError("Couldn't send a new code. Try again in a moment.");
    }
  }

  return (
    <AuthLayout
      title="Confirm your email"
      subtitle="One last step — this proves the address is really yours."
      footer={
        <>
          Wrong address?{" "}
          <Link component={RouterLink} to="/register">Create the account again</Link>
          {" · "}
          <Link component={RouterLink} to="/login">Log in</Link>
        </>
      }
    >
      <Box component="form" onSubmit={submit}>
        <Stack spacing={2.5}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
            <MarkEmailUnreadRoundedIcon color="primary" sx={{ fontSize: 32 }} />
            <Typography variant="body2">
              We sent a 6-digit code to <strong>{email || "your email"}</strong>. It expires in 15 minutes.
            </Typography>
          </Stack>

          {devMode && (
            <Alert severity="warning" icon={<TerminalRoundedIcon />}>
              Development mode: emails aren't really sent — the code is printed in the backend terminal.
            </Alert>
          )}
          {error && <Alert severity="error">{error}</Alert>}
          {info && <Alert severity="info">{info}</Alert>}

          {!params.get("email") && (
            <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required fullWidth />
          )}

          <TextField
            label="Verification code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            autoFocus
            fullWidth
            placeholder="123456"
            slotProps={{
              htmlInput: {
                inputMode: "numeric",
                autoComplete: "one-time-code",
                maxLength: 6,
                style: { fontFamily: "monospace", fontSize: 28, letterSpacing: 12, textAlign: "center" },
              },
            }}
          />

          <Button type="submit" variant="contained" size="large" fullWidth disabled={submitting || code.length !== 6}>
            {submitting ? <CircularProgress size={22} color="inherit" /> : "Confirm and continue"}
          </Button>

          <Button variant="text" disabled={wait > 0 || !email} onClick={resend}>
            {wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
          </Button>
        </Stack>
      </Box>
    </AuthLayout>
  );
}
