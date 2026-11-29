/**
 * ProfilePage — beautifully designed profile view.
 *
 * Sections:
 *   1. Gradient hero with big avatar + name + role chip
 *   2. "Personal information" card (name editable by the ADMIN only —
 *      students and instructors see it read-only; the backend enforces this)
 *   3. "Security" card (change password form)
 */

import { useEffect, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  InputAdornment,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import VisibilityRoundedIcon from "@mui/icons-material/VisibilityRounded";
import VisibilityOffRoundedIcon from "@mui/icons-material/VisibilityOffRounded";
import EmailRoundedIcon from "@mui/icons-material/EmailRounded";
import BadgeRoundedIcon from "@mui/icons-material/BadgeRounded";
import CalendarMonthRoundedIcon from "@mui/icons-material/CalendarMonthRounded";
import LockResetRoundedIcon from "@mui/icons-material/LockResetRounded";
import VerifiedUserRoundedIcon from "@mui/icons-material/VerifiedUserRounded";
import CastForEducationRoundedIcon from "@mui/icons-material/CastForEducationRounded";
import VpnKeyRoundedIcon from "@mui/icons-material/VpnKeyRounded";

import { useAuth } from "../auth/AuthContext";
import {
  changeMyPassword,
  getMyProfile,
  updateMyProfile,
} from "../api/users";
import { PageSkeleton } from "../components/ui";

function initialsFromName(name = "") {
  return name
    .split(" ")
    .filter(Boolean)
    .map((s) => s[0].toUpperCase())
    .slice(0, 2)
    .join("");
}

function roleColor(role) {
  if (role === "admin") return "secondary";
  if (role === "instructor") return "primary";
  return "default";
}

export default function ProfilePage() {
  const { user: authUser, becomeInstructor } = useAuth();
  const [profile, setProfile] = useState(authUser);
  const [loading, setLoading] = useState(true);
  const [snack, setSnack] = useState(null);

  // Name edit state
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [pwError, setPwError] = useState(null);
  const [savingPw, setSavingPw] = useState(false);

  // Become-instructor state
  const [accessCode, setAccessCode] = useState("");
  const [becomingInstructor, setBecomingInstructor] = useState(false);
  const [biError, setBiError] = useState(null);

  useEffect(() => {
    getMyProfile()
      .then((p) => {
        setProfile(p);
        setNameDraft(p.name);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  function startEditName() {
    setNameDraft(profile?.name || "");
    setEditingName(true);
  }
  function cancelEditName() {
    if (savingName) return;
    setEditingName(false);
  }
  async function saveName() {
    const v = nameDraft.trim();
    if (v.length < 2 || v.length > 80) {
      setSnack({ severity: "error", message: "Name must be 2-80 characters." });
      return;
    }
    if (v === profile.name) {
      setEditingName(false);
      return;
    }
    setSavingName(true);
    try {
      const updated = await updateMyProfile({ name: v });
      setProfile(updated);
      setEditingName(false);
      setSnack({ severity: "success", message: "Profile updated." });
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Update failed.",
      });
    } finally {
      setSavingName(false);
    }
  }

  async function handleBecomeInstructor(e) {
    e.preventDefault();
    setBiError(null);
    if (!accessCode.trim()) {
      setBiError("Please enter your access code.");
      return;
    }
    setBecomingInstructor(true);
    try {
      const updated = await becomeInstructor(accessCode.trim());
      setProfile(updated);
      setAccessCode("");
      setSnack({
        severity: "success",
        message: "🎓 You are now an Instructor! Your sidebar has been updated.",
      });
    } catch (err) {
      setBiError(
        err.response?.data?.detail || "Failed to upgrade. Check your access code.",
      );
    } finally {
      setBecomingInstructor(false);
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setPwError(null);
    if (newPassword.length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("New password and confirmation do not match.");
      return;
    }
    setSavingPw(true);
    try {
      await changeMyPassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSnack({ severity: "success", message: "Password updated." });
    } catch (err) {
      setPwError(
        err.response?.data?.detail || "Could not change password.",
      );
    } finally {
      setSavingPw(false);
    }
  }

  if (loading || !profile) {
    return (
      <PageSkeleton variant="list" />
    );
  }

  return (
    <Box>
      {/* ---------- Hero ---------- */}
      <Box
        sx={{
          position: "relative",
          borderRadius: 3,
          overflow: "hidden",
          bgcolor: (t) => t.palette.surface.ink,
          backgroundImage:
            "repeating-linear-gradient(0deg, transparent 0 35px, rgba(255,255,255,0.035) 35px 36px)",
          color: "#EEF3EF",
          p: { xs: 3, sm: 5 },
          mb: 4,
        }}
      >
        <Stack sx={{ alignItems: "center" }}
          direction={{ xs: "column", sm: "row" }}
          spacing={3}
        >
          <Avatar
            sx={{
              width: 96,
              height: 96,
              bgcolor: "rgba(255,255,255,0.1)",
              color: "#EEF3EF",
              fontSize: 32,
              fontWeight: 600,
              border: "1px solid rgba(255,255,255,0.2)",
            }}
          >
            {initialsFromName(profile.name)}
          </Avatar>
          <Box sx={{ textAlign: { xs: "center", sm: "left" } }}>
            <Typography variant="h4" component="h1">
              {profile.name}
            </Typography>
            <Typography sx={{ opacity: 0.75, mt: 0.5 }}>
              {profile.email}
            </Typography>
            <Box sx={{ mt: 1.5 }}>
              <Chip
                icon={<VerifiedUserRoundedIcon />}
                label={profile.role}
                color={roleColor(profile.role)}
                sx={{
                  bgcolor: "rgba(255,255,255,0.12)",
                  color: "#EEF3EF",
                  textTransform: "capitalize",
                  fontWeight: 600,
                  "& .MuiChip-icon": { color: "#EEF3EF" },
                }}
              />
            </Box>
          </Box>
        </Stack>
      </Box>

      {/* ---------- Become Instructor (only for students) ---------- */}
      {profile.role === "student" && (
        <Card
          variant="outlined"
          sx={{
            mb: 3,
            borderColor: "primary.100",
            bgcolor: "primary.50",
          }}
        >
          <CardContent
            sx={{ p: 3 }}
            component="form"
            onSubmit={handleBecomeInstructor}
          >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", mb: 1 }}>
              <CastForEducationRoundedIcon color="primary" />
              <Typography variant="h6">Are you an instructor?</Typography>
            </Stack>
            <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
              If you have an instructor access code, enter it here to be
              promoted from Student to Instructor.
            </Typography>

            {biError && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {biError}
              </Alert>
            )}

            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                label="Access code"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                fullWidth
                size="small"
                placeholder="e.g. TEACH2026"
                slotProps={{ input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <VpnKeyRoundedIcon
                        fontSize="small"
                        color="action"
                      />
                    </InputAdornment>
                  ),
                } }}
              />
              <Button
                type="submit"
                variant="contained"
                disabled={becomingInstructor}
                sx={{ minWidth: 160 }}
              >
                {becomingInstructor ? (
                  <CircularProgress size={20} color="inherit" />
                ) : (
                  "Become Instructor"
                )}
              </Button>
            </Stack>
          </CardContent>
        </Card>
      )}

      {/* ---------- Two-column grid ---------- */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
          gap: 3,
        }}
      >
        {/* ---------- Personal Information ---------- */}
        <Card variant="outlined">
          <CardContent sx={{ p: 3 }}>
            <Stack
              direction="row"
              sx={{ alignItems: "center", justifyContent: "space-between", mb: 2 }}
            >
              <Typography variant="h6">Personal information</Typography>
              {!editingName && profile.role === "admin" && (
                <Button
                  size="small"
                  startIcon={<EditRoundedIcon />}
                  onClick={startEditName}
                >
                  Edit name
                </Button>
              )}
            </Stack>
            <Divider sx={{ mb: 2 }} />

            <Stack spacing={2.5}>
              {/* Name */}
              <Box>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
                  <BadgeRoundedIcon fontSize="small" color="action" />
                  <Typography sx={{ color: "text.secondary" }} variant="caption">
                    NAME
                  </Typography>
                </Stack>
                {editingName ? (
                  <Stack sx={{ alignItems: "center" }} direction="row" spacing={1}>
                    <TextField
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      autoFocus
                      fullWidth
                      size="small"
                      slotProps={{ htmlInput: { maxLength: 80 } }}
                    />
                    <IconButton
                      color="success"
                      onClick={saveName}
                      disabled={savingName}
                    >
                      {savingName ? (
                        <CircularProgress size={20} />
                      ) : (
                        <CheckRoundedIcon />
                      )}
                    </IconButton>
                    <IconButton onClick={cancelEditName} disabled={savingName}>
                      <CloseRoundedIcon />
                    </IconButton>
                  </Stack>
                ) : (
                  <>
                    <Typography variant="body1">{profile.name}</Typography>
                    {profile.role !== "admin" && (
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>
                        Your name is managed by the administration. Contact the admin if it needs a correction.
                      </Typography>
                    )}
                  </>
                )}
              </Box>

              {/* Email */}
              <Box>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
                  <EmailRoundedIcon fontSize="small" color="action" />
                  <Typography sx={{ color: "text.secondary" }} variant="caption">
                    EMAIL
                  </Typography>
                </Stack>
                <Typography variant="body1">{profile.email}</Typography>
                <Typography sx={{ color: "text.secondary" }} variant="caption">
                  Email cannot be changed.
                </Typography>
              </Box>

              {/* Joined */}
              <Box>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
                  <CalendarMonthRoundedIcon fontSize="small" color="action" />
                  <Typography sx={{ color: "text.secondary" }} variant="caption">
                    JOINED
                  </Typography>
                </Stack>
                <Typography variant="body1">
                  {new Date(profile.created_at).toLocaleDateString(undefined, {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                  })}
                </Typography>
              </Box>
            </Stack>
          </CardContent>
        </Card>

        {/* ---------- Security ---------- */}
        <Card variant="outlined">
          <CardContent sx={{ p: 3 }} component="form" onSubmit={handleChangePassword}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 2 }}>
              <LockResetRoundedIcon />
              <Typography variant="h6">Change password</Typography>
            </Stack>
            <Divider sx={{ mb: 2 }} />

            <Stack spacing={2}>
              {pwError && <Alert severity="error">{pwError}</Alert>}

              <TextField
                label="Current password"
                type={showCurrent ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                fullWidth
                size="small"
                required
                slotProps={{ input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        edge="end"
                        size="small"
                        onClick={() => setShowCurrent((v) => !v)}
                      >
                        {showCurrent ? (
                          <VisibilityOffRoundedIcon fontSize="small" />
                        ) : (
                          <VisibilityRoundedIcon fontSize="small" />
                        )}
                      </IconButton>
                    </InputAdornment>
                  ),
                } }}
              />
              <TextField
                label="New password"
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                fullWidth
                size="small"
                required
                                helperText="At least 8 characters."
                slotProps={{ htmlInput: { minLength: 8 }, input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        edge="end"
                        size="small"
                        onClick={() => setShowNew((v) => !v)}
                      >
                        {showNew ? (
                          <VisibilityOffRoundedIcon fontSize="small" />
                        ) : (
                          <VisibilityRoundedIcon fontSize="small" />
                        )}
                      </IconButton>
                    </InputAdornment>
                  ),
                } }}
              />
              <TextField
                label="Confirm new password"
                type={showNew ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                fullWidth
                size="small"
                required
              />

              <Button
                type="submit"
                variant="contained"
                disabled={
                  savingPw ||
                  !currentPassword ||
                  !newPassword ||
                  !confirmPassword
                }
                sx={{ alignSelf: "flex-start" }}
              >
                {savingPw ? (
                  <CircularProgress size={20} color="inherit" />
                ) : (
                  "Update password"
                )}
              </Button>
            </Stack>
          </CardContent>
        </Card>
      </Box>

      <Snackbar
        open={Boolean(snack)}
        autoHideDuration={3500}
        onClose={() => setSnack(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        {snack ? (
          <Alert severity={snack.severity} onClose={() => setSnack(null)}>
            {snack.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Box>
  );
}
