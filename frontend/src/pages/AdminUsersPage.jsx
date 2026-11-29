/**
 * AdminUsersPage — admin-only table of all users with role-change actions.
 */

import { useEffect, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import BadgeRoundedIcon from "@mui/icons-material/BadgeRounded";

import { useAuth } from "../auth/AuthContext";
import { listUsers, updateUserName, updateUserRole } from "../api/users";
import { PageSkeleton } from "../components/ui";

function initialsFromName(name = "") {
  return name
    .split(" ")
    .filter(Boolean)
    .map((s) => s[0].toUpperCase())
    .slice(0, 2)
    .join("");
}

function roleChipColor(role) {
  if (role === "admin") return "secondary";
  if (role === "instructor") return "primary";
  return "default";
}

function avatarColor(role) {
  if (role === "admin") return "secondary.main";
  if (role === "instructor") return "primary.main";
  return "grey.500";
}

export default function AdminUsersPage() {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editTarget, setEditTarget] = useState(null); // user being edited
  const [newRole, setNewRole] = useState("student");
  const [submitting, setSubmitting] = useState(false);
  const [snack, setSnack] = useState(null);
  const [nameTarget, setNameTarget] = useState(null); // user whose name is being corrected
  const [nameDraft, setNameDraft] = useState("");

  useEffect(() => {
    listUsers()
      .then(setUsers)
      .catch((err) =>
        setError(err.response?.data?.detail || "Failed to load users."),
      )
      .finally(() => setLoading(false));
  }, []);

  function openEdit(u) {
    setEditTarget(u);
    setNewRole(u.role === "admin" ? "student" : u.role);
  }

  function closeEdit() {
    if (submitting) return;
    setEditTarget(null);
  }

  async function handleSaveRole() {
    if (!editTarget) return;
    setSubmitting(true);
    try {
      const updated = await updateUserRole(editTarget.id, newRole);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setSnack({
        severity: "success",
        message: `${updated.name} is now a ${updated.role}.`,
      });
      closeEdit();
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Failed to update role.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveName() {
    const v = nameDraft.trim().replace(/\s+/g, " ");
    if (v.length < 2 || v.length > 80) {
      setSnack({ severity: "error", message: "Name must be 2-80 characters." });
      return;
    }
    setSubmitting(true);
    try {
      const updated = await updateUserName(nameTarget.id, v);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setSnack({ severity: "success", message: `Name updated to "${updated.name}".` });
      setNameTarget(null);
    } catch (err) {
      setSnack({ severity: "error", message: err.response?.data?.detail || "Failed to update name." });
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <PageSkeleton variant="list" />
    );
  }

  return (
    <Box>
      <Typography variant="h4" gutterBottom>
        User Management
      </Typography>
      <Typography sx={{ color: "text.secondary", mb: 3 }}>
        View all registered users, correct names, and promote students to
        instructors (or back). Users can't change their own names — only you can.
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <Paper variant="outlined" sx={{ overflow: "hidden" }}>
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 600 }}>User</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Email</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Role</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Joined</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600 }}>
                  Actions
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {users.map((u) => {
                const isSelf = u.id === user?.id;
                const isAdmin = u.role === "admin";
                return (
                  <TableRow
                    key={u.id}
                    hover
                    sx={{
                      "&:last-child td, &:last-child th": { border: 0 },
                    }}
                  >
                    <TableCell>
                      <Stack sx={{ alignItems: "center" }} direction="row" spacing={1.5}>
                        <Avatar
                          sx={{
                            bgcolor: avatarColor(u.role),
                            width: 36,
                            height: 36,
                            fontSize: 14,
                          }}
                        >
                          {initialsFromName(u.name)}
                        </Avatar>
                        <Box>
                          <Typography sx={{ fontWeight: 500 }} variant="body2">
                            {u.name}
                            {isSelf && (
                              <Typography
                                component="span"
                                variant="caption"
                                sx={{ color: "text.secondary", ml: 1 }}
                              >
                                (you)
                              </Typography>
                            )}
                          </Typography>
                        </Box>
                      </Stack>
                    </TableCell>
                    <TableCell>
                      <Typography sx={{ color: "text.secondary" }} variant="body2">
                        {u.email}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={u.role}
                        size="small"
                        color={roleChipColor(u.role)}
                        sx={{ textTransform: "capitalize" }}
                      />
                    </TableCell>
                    <TableCell>
                      <Typography sx={{ color: "text.secondary" }} variant="caption">
                        {new Date(u.created_at).toLocaleDateString()}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Tooltip title="Correct name">
                        <IconButton
                          onClick={() => {
                            setNameTarget(u);
                            setNameDraft(u.name);
                          }}
                        >
                          <BadgeRoundedIcon />
                        </IconButton>
                      </Tooltip>
                      {isAdmin ? (
                        <Tooltip title="Admin accounts cannot be edited">
                          <span>
                            <IconButton disabled>
                              <EditRoundedIcon />
                            </IconButton>
                          </span>
                        </Tooltip>
                      ) : (
                        <Tooltip title="Change role">
                          <IconButton onClick={() => openEdit(u)}>
                            <EditRoundedIcon />
                          </IconButton>
                        </Tooltip>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      {/* ---------- Correct name dialog ---------- */}
      <Dialog open={Boolean(nameTarget)} onClose={() => !submitting && setNameTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Correct name</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              {nameTarget?.email}
            </Typography>
            <TextField
              label="Full name"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              autoFocus
              fullWidth
              slotProps={{ htmlInput: { maxLength: 80 } }}
              onKeyDown={(e) => e.key === "Enter" && handleSaveName()}
            />
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              The new name appears everywhere — course lists, gradebooks and the forum.
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNameTarget(null)} disabled={submitting}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveName} disabled={submitting || nameDraft.trim() === nameTarget?.name}>
            {submitting ? <CircularProgress size={20} color="inherit" /> : "Save"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ---------- Edit role dialog ---------- */}
      <Dialog open={Boolean(editTarget)} onClose={closeEdit} maxWidth="xs" fullWidth>
        <DialogTitle>Change role</DialogTitle>
        <DialogContent dividers>
          {editTarget && (
            <Stack spacing={2.5} sx={{ pt: 1 }}>
              <Stack sx={{ alignItems: "center" }} direction="row" spacing={2}>
                <Avatar
                  sx={{
                    bgcolor: avatarColor(editTarget.role),
                    width: 48,
                    height: 48,
                  }}
                >
                  {initialsFromName(editTarget.name)}
                </Avatar>
                <Box>
                  <Typography sx={{ fontWeight: 600 }} variant="body1">
                    {editTarget.name}
                  </Typography>
                  <Typography sx={{ color: "text.secondary" }} variant="body2">
                    {editTarget.email}
                  </Typography>
                </Box>
              </Stack>
              <TextField
                select
                label="New role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                fullWidth
              >
                <MenuItem value="student">Student</MenuItem>
                <MenuItem value="instructor">Instructor</MenuItem>
              </TextField>
              <Typography sx={{ color: "text.secondary" }} variant="caption">
                Admins can only switch between Student and Instructor. The
                "admin" role is reserved and assigned via seed script.
              </Typography>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeEdit} disabled={submitting}>
            Cancel
          </Button>
          <Button
            onClick={handleSaveRole}
            variant="contained"
            disabled={submitting}
          >
            {submitting ? <CircularProgress size={20} color="inherit" /> : "Save"}
          </Button>
        </DialogActions>
      </Dialog>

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
