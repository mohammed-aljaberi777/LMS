/**
 * EditCourseDialog — the teacher changes the course name, description,
 * category and picture at any time.
 *
 * Props: open, course, onClose, onSaved(updatedCourse)
 */

import { useEffect, useRef, useState } from "react";
import {
  Alert,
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
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";

import { listCategories } from "../api/categories";
import { changeCourseThumbnail, removeCourseThumbnail, updateCourse } from "../api/courses";
import { CourseCover } from "./ui";

const NONE = "__none__";

export default function EditCourseDialog({ open, course, onClose, onSaved }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(NONE);
  const [categories, setCategories] = useState([]);
  const [file, setFile] = useState(null);       // new picture chosen
  const [preview, setPreview] = useState(null);
  const [removePic, setRemovePic] = useState(false);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    if (!open || !course) return;
    setTitle(course.title);
    setDescription(course.description);
    setCategory(course.category || NONE);
    setFile(null);
    setPreview(null);
    setRemovePic(false);
    setError(null);
    listCategories().then(setCategories).catch(() => setCategories([]));
  }, [open, course]);

  function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) return setError("The picture must be JPEG, PNG or WebP.");
    if (f.size > 3 * 1024 * 1024) return setError("The picture is too large (max 3 MB).");
    setError(null);
    setFile(f);
    setRemovePic(false);
    setPreview(URL.createObjectURL(f));
  }

  async function save() {
    if (title.trim().length < 3) return setError("The name must be at least 3 characters.");
    if (description.trim().length < 10) return setError("The description must be at least 10 characters.");
    setSaving(true);
    setError(null);
    try {
      let updated = await updateCourse(course.id, {
        title: title.trim(),
        description: description.trim(),
        category: category === NONE ? "" : category,
      });
      if (file) updated = await changeCourseThumbnail(course.id, file);
      else if (removePic && course.thumbnail_url) updated = await removeCourseThumbnail(course.id);
      onSaved?.(updated);
      onClose();
    } catch (err) {
      const d = err.response?.data?.detail;
      setError(typeof d === "string" ? d : Array.isArray(d) ? d[0]?.msg : "Could not save the course.");
    } finally {
      setSaving(false);
    }
  }

  const shown = preview || (removePic ? null : course?.thumbnail_url);

  return (
    <Dialog open={open} onClose={() => !saving && onClose()} maxWidth="sm" fullWidth>
      <DialogTitle>Edit course</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField label="Course name" value={title} onChange={(e) => setTitle(e.target.value)} fullWidth
            slotProps={{ htmlInput: { maxLength: 120 } }} />
          <TextField label="Description" value={description} onChange={(e) => setDescription(e.target.value)} fullWidth
            multiline minRows={3} slotProps={{ htmlInput: { maxLength: 2000 } }} />
          <TextField select label="Category" value={category} onChange={(e) => setCategory(e.target.value)} fullWidth>
            <MenuItem value={NONE}><em>None</em></MenuItem>
            {/* keep the current one even if the admin renamed / removed it */}
            {course?.category && !categories.some((c) => c.name === course.category) && (
              <MenuItem value={course.category}>{course.category}</MenuItem>
            )}
            {categories.map((c) => <MenuItem key={c.id} value={c.name}>{c.name}</MenuItem>)}
          </TextField>

          <Box>
            <Typography variant="overline" sx={{ color: "text.secondary" }}>Picture</Typography>
            <Box sx={{ borderRadius: 2, overflow: "hidden", border: 1, borderColor: "divider", mt: 0.5 }}>
              <CourseCover title={title || course?.title} src={shown} height={150} />
            </Box>
            <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
              <Button size="small" startIcon={<ImageRoundedIcon />} onClick={() => input.current?.click()}>
                {shown ? "Change picture" : "Add picture"}
              </Button>
              {shown && (
                <Button size="small" color="error" startIcon={<DeleteOutlineRoundedIcon />}
                  onClick={() => { setFile(null); setPreview(null); setRemovePic(true); }}>
                  Remove
                </Button>
              )}
              <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={pick} />
            </Stack>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>JPEG, PNG or WebP · max 3 MB</Typography>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={save} disabled={saving}>
          {saving ? <CircularProgress size={20} color="inherit" /> : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
