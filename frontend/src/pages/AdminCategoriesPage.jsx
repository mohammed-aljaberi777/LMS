/**
 * AdminCategoriesPage — admin-only management of course categories.
 *
 * Features:
 *   - List all categories (sorted by name)
 *   - Create a new category
 *   - Rename a category (bulk-updates courses on the backend)
 *   - Delete a category (sets affected courses' category to null)
 */

import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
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
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import CategoryRoundedIcon from "@mui/icons-material/CategoryRounded";

import {
  createCategory,
  deleteCategory,
  listCategories,
  renameCategory,
} from "../api/categories";
import { PageSkeleton } from "../components/ui";

export default function AdminCategoriesPage() {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [snack, setSnack] = useState(null);

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [createError, setCreateError] = useState(null);
  const [creating, setCreating] = useState(false);

  // Edit dialog
  const [editTarget, setEditTarget] = useState(null);
  const [editName, setEditName] = useState("");
  const [editError, setEditError] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    listCategories()
      .then(setCategories)
      .catch((err) =>
        setError(err.response?.data?.detail || "Failed to load categories."),
      )
      .finally(() => setLoading(false));
  }, []);

  function openCreate() {
    setNewName("");
    setCreateError(null);
    setCreateOpen(true);
  }
  function closeCreate() {
    if (creating) return;
    setCreateOpen(false);
  }
  async function handleCreate() {
    setCreateError(null);
    const name = newName.trim();
    if (name.length < 2) {
      setCreateError("Name must be at least 2 characters.");
      return;
    }
    setCreating(true);
    try {
      const created = await createCategory(name);
      setCategories((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setSnack({ severity: "success", message: `Created "${created.name}".` });
      closeCreate();
    } catch (err) {
      setCreateError(
        err.response?.data?.detail || "Failed to create category.",
      );
    } finally {
      setCreating(false);
    }
  }

  function openEdit(c) {
    setEditTarget(c);
    setEditName(c.name);
    setEditError(null);
  }
  function closeEdit() {
    if (savingEdit) return;
    setEditTarget(null);
  }
  async function handleSaveEdit() {
    setEditError(null);
    const name = editName.trim();
    if (name.length < 2) {
      setEditError("Name must be at least 2 characters.");
      return;
    }
    setSavingEdit(true);
    try {
      const updated = await renameCategory(editTarget.id, name);
      setCategories((prev) =>
        prev
          .map((c) => (c.id === updated.id ? updated : c))
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
      setSnack({
        severity: "success",
        message: `Renamed to "${updated.name}". Affected courses were updated.`,
      });
      closeEdit();
    } catch (err) {
      setEditError(err.response?.data?.detail || "Failed to rename.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(c) {
    if (
      !window.confirm(
        `Delete "${c.name}"? Any courses using this category will lose it (set to None).`,
      )
    )
      return;
    try {
      await deleteCategory(c.id);
      setCategories((prev) => prev.filter((x) => x.id !== c.id));
      setSnack({ severity: "success", message: `Deleted "${c.name}".` });
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Delete failed.",
      });
    }
  }

  if (loading) {
    return (
      <PageSkeleton variant="list" />
    );
  }

  return (
    <Box>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1}
        sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between", mb: 1 }}
      >
        <Typography variant="h4">Course categories</Typography>
        <Button
          variant="contained"
          startIcon={<AddRoundedIcon />}
          onClick={openCreate}
        >
          New category
        </Button>
      </Stack>
      <Typography sx={{ color: "text.secondary", mb: 3 }}>
        Manage the catalog of categories instructors choose from. Renaming a
        category updates all affected courses automatically.
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {categories.length === 0 ? (
        <Paper sx={{ p: { xs: 4, sm: 6 }, textAlign: "center" }} variant="outlined">
          <CategoryRoundedIcon
            sx={{ fontSize: 56, color: "text.disabled" }}
          />
          <Typography variant="body1" sx={{ mt: 1 }}>
            No categories yet.
          </Typography>
          <Typography sx={{ color: "text.secondary" }} variant="body2">
            Click "New category" to create one.
          </Typography>
        </Paper>
      ) : (
        <Paper variant="outlined" sx={{ overflow: "hidden" }}>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 600 }}>Name</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Created</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600 }}>
                    Actions
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {categories.map((c) => (
                  <TableRow key={c.id} hover>
                    <TableCell>
                      <Stack sx={{ alignItems: "center" }} direction="row" spacing={1.5}>
                        <CategoryRoundedIcon color="primary" fontSize="small" />
                        <Typography sx={{ fontWeight: 500 }} variant="body2">
                          {c.name}
                        </Typography>
                      </Stack>
                    </TableCell>
                    <TableCell>
                      <Typography sx={{ color: "text.secondary" }} variant="caption">
                        {new Date(c.created_at).toLocaleDateString()}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Tooltip title="Rename">
                        <IconButton onClick={() => openEdit(c)}>
                          <EditRoundedIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete">
                        <IconButton
                          color="error"
                          onClick={() => handleDelete(c)}
                        >
                          <DeleteOutlineRoundedIcon />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}

      {/* ---------- Create dialog ---------- */}
      <Dialog
        open={createOpen}
        onClose={closeCreate}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>New category</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {createError && <Alert severity="error">{createError}</Alert>}
            <TextField
              label="Category name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
              fullWidth
              slotProps={{ htmlInput: { maxLength: 60 } }}
              placeholder="e.g. Chemistry"
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeCreate} disabled={creating}>
            Cancel
          </Button>
          <Button
            onClick={handleCreate}
            variant="contained"
            disabled={creating}
          >
            {creating ? (
              <CircularProgress size={20} color="inherit" />
            ) : (
              "Create"
            )}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ---------- Edit dialog ---------- */}
      <Dialog
        open={Boolean(editTarget)}
        onClose={closeEdit}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Rename category</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {editError && <Alert severity="error">{editError}</Alert>}
            <Typography sx={{ color: "text.secondary" }} variant="body2">
              Current name: <strong>{editTarget?.name}</strong>
            </Typography>
            <TextField
              label="New name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              autoFocus
              fullWidth
              slotProps={{ htmlInput: { maxLength: 60 } }}
              onKeyDown={(e) => e.key === "Enter" && handleSaveEdit()}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeEdit} disabled={savingEdit}>
            Cancel
          </Button>
          <Button
            onClick={handleSaveEdit}
            variant="contained"
            disabled={savingEdit}
          >
            {savingEdit ? (
              <CircularProgress size={20} color="inherit" />
            ) : (
              "Save"
            )}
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
