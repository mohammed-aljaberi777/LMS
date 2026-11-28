/**
 * CreateCourseDialog — instructor's "new course" form.
 *
 * Fields: title, description, category (optional), thumbnail image (optional).
 */

import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import ImageRoundedIcon from "@mui/icons-material/ImageRounded";

import { listCategories } from "../api/categories";

const THUMBNAIL_ACCEPT = "image/jpeg,image/png,image/webp";
const NO_CATEGORY = "__none__";

export default function CreateCourseDialog({ open, onClose, onCreate }) {
  const fileInputRef = useRef();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(NO_CATEGORY);
  const [categories, setCategories] = useState([]);
  const [thumbnail, setThumbnail] = useState(null);
  const [thumbnailPreview, setThumbnailPreview] = useState(null);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Load categories once the dialog opens (or on mount, harmless).
  useEffect(() => {
    if (!open) return;
    listCategories()
      .then(setCategories)
      .catch(() => setCategories([]));
  }, [open]);

  function reset() {
    setTitle("");
    setDescription("");
    setCategory(NO_CATEGORY);
    setThumbnail(null);
    setThumbnailPreview(null);
    setError(null);
  }

  function handleClose() {
    if (submitting) return;
    reset();
    onClose();
  }

  function handleThumbnailPick(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    setThumbnail(f);
    setThumbnailPreview(URL.createObjectURL(f));
  }

  async function handleSubmit() {
    setError(null);
    if (title.trim().length < 3) {
      setError("Title must be at least 3 characters.");
      return;
    }
    if (description.trim().length < 10) {
      setError("Description must be at least 10 characters.");
      return;
    }
    setSubmitting(true);
    try {
      await onCreate({
        title: title.trim(),
        description: description.trim(),
        category: category === NO_CATEGORY ? undefined : category,
        thumbnail: thumbnail || undefined,
      });
      handleClose();
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to create course.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
      <DialogTitle>New Course</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}

          <TextField
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            fullWidth
            autoFocus
            slotProps={{ htmlInput: { maxLength: 120 } }}
          />
          <TextField
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            fullWidth
            multiline
            minRows={3}
            slotProps={{ htmlInput: { maxLength: 2000 } }}
            helperText="What will students learn?"
          />
          <TextField
            select
            label="Category (optional)"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            fullWidth
            helperText={
              categories.length === 0
                ? "No categories defined yet. Ask an admin to create some."
                : "Pick from the admin-managed catalog."
            }
          >
            <MenuItem value={NO_CATEGORY}>
              <em>None</em>
            </MenuItem>
            {categories.map((c) => (
              <MenuItem key={c.id} value={c.name}>
                {c.name}
              </MenuItem>
            ))}
          </TextField>

          <Box>
            <Typography sx={{ color: "text.secondary" }} variant="overline">
              Course thumbnail (optional)
            </Typography>
            <Stack direction="row" spacing={2} sx={{ alignItems: "center", mt: 1 }}>
              <Avatar
                src={thumbnailPreview}
                variant="rounded"
                sx={{
                  width: 96,
                  height: 64,
                  bgcolor: "action.hover",
                }}
              >
                <ImageRoundedIcon color="disabled" />
              </Avatar>
              <Button
                variant="outlined"
                component="label"
                size="small"
              >
                {thumbnail ? "Change image" : "Choose image"}
                <input
                  ref={fileInputRef}
                  type="file"
                  hidden
                  accept={THUMBNAIL_ACCEPT}
                  onChange={handleThumbnailPick}
                />
              </Button>
              {thumbnail && (
                <Button
                  size="small"
                  onClick={() => {
                    setThumbnail(null);
                    setThumbnailPreview(null);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                >
                  Remove
                </Button>
              )}
            </Stack>
            <Typography
              variant="caption"
              sx={{ color: "text.secondary", display: "block", mt: 1 }}
            >
              JPEG, PNG, or WebP. Max 3 MB.
            </Typography>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          onClick={handleSubmit}
          variant="contained"
          disabled={submitting}
        >
          {submitting ? (
            <CircularProgress size={20} color="inherit" />
          ) : (
            "Create course"
          )}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
