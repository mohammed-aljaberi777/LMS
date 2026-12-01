/**
 * RegisterPage — name + email + password.
 * Backend always creates the user as "student" (security rule).
 * On success, AuthContext.register() auto-logs them in.
 */

import { useEffect, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Link,
  Stack,
  TextField,
} from "@mui/material";

import AuthLayout from "../components/AuthLayout";

import { useAuth } from "../auth/AuthContext";
import { api } from "../api/client";

export default function RegisterPage() {
  const { register } = useAuth();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [rules, setRules] = useState(null); // { registration_domains, verification_required }

  useEffect(() => {
    api.get("/auth/config").then((r) => setRules(r.data)).catch(() => {});
  }, []);
  const domains = rules?.registration_domains || [];

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);

    if (domains.length && !domains.includes(email.trim().toLowerCase().split("@")[1])) {
      setError(`Please use your university email (${domains.map((d) => "@" + d).join(" or ")}).`);
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setSubmitting(true);
    try {
      await register(name, email, password);
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(
        typeof detail === "string"
          ? detail
          : "Registration failed. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="You'll start as a student. Instructors can upgrade from their profile."
      footer={
        <>
          Already have an account?{" "}
          <Link component={RouterLink} to="/login">
            Log in
          </Link>
        </>
      }
    >
      <Box component="form" onSubmit={handleSubmit}>
        {error && (
          <Alert severity="error" sx={{ mb: 2.5 }}>
            {error}
          </Alert>
        )}

        <Stack spacing={2.5}>
          <TextField
            label="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            fullWidth
            autoFocus
            autoComplete="name"
          />
          <TextField
            label={domains.length ? "University email" : "Email"}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            fullWidth
            autoComplete="email"
            placeholder={domains.length ? `name@${domains[0]}` : undefined}
            helperText={
              rules?.verification_required
                ? `We'll send a 6-digit code to confirm it's yours${domains.length ? ` · only @${domains.join(", @")} addresses` : ""}.`
                : domains.length ? `Only @${domains.join(", @")} addresses` : undefined
            }
          />
          <TextField
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            fullWidth
            slotProps={{ htmlInput: { minLength: 8 } }}
            autoComplete="new-password"
            helperText="At least 8 characters"
          />
          <Button type="submit" variant="contained" size="large" disabled={submitting} fullWidth>
            {submitting ? <CircularProgress size={22} color="inherit" /> : "Create account"}
          </Button>
        </Stack>
      </Box>
    </AuthLayout>
  );
}
