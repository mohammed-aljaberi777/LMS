/**
 * TrashPage — URL: /trash
 *
 * Deleted courses, projects and assignments. Nothing in here is lost:
 * "Restore" puts it back exactly as it was (students, submissions, grades...).
 * Teachers see their own items; the admin sees everything and is the only one
 * who can delete forever (typing the exact title to confirm).
 */

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import RestoreFromTrashRoundedIcon from "@mui/icons-material/RestoreFromTrashRounded";
import DeleteForeverRoundedIcon from "@mui/icons-material/DeleteForeverRounded";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";
import AccountTreeRoundedIcon from "@mui/icons-material/AccountTreeRounded";
import AssignmentRoundedIcon from "@mui/icons-material/AssignmentRounded";

import { api } from "../api/client";
import { apiError } from "../api/gradebooks";
import { EmptyState, PageHeader, PageSkeleton } from "../components/ui";

const KIND = {
  course: { label: "Course", Icon: SchoolRoundedIcon },
  project: { label: "Project", Icon: AccountTreeRoundedIcon },
  assignment: { label: "Assignment", Icon: AssignmentRoundedIcon },
};

export default function TrashPage() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [snack, setSnack] = useState(null);
  const [purgeItem, setPurgeItem] = useState(null);
  const [typed, setTyped] = useState("");

  const load = useCallback(async () => {
    try {
      setItems((await api.get("/trash")).data);
      setError(null);
    } catch (err) {
      setError(apiError(err, "Could not load the deleted items."));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function restore(it) {
    setBusy(true);
    try {
      await api.post(`/trash/${it.id}/restore`);
      setSnack({ severity: "success", message: `"${it.title}" is back, exactly as it was.` });
      await load();
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Could not restore.") });
    } finally {
      setBusy(false);
    }
  }

  async function purge() {
    setBusy(true);
    try {
      await api.delete(`/trash/${purgeItem.id}`, { params: { confirm: typed } });
      setSnack({ severity: "success", message: `"${purgeItem.title}" was deleted forever.` });
      setPurgeItem(null);
      await load();
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Could not delete.") });
    } finally {
      setBusy(false);
    }
  }

  if (!items && !error) return <PageSkeleton variant="list" />;

  return (
    <>
      <PageHeader title="Deleted items" description="Deleted courses, projects and assignments. Nothing here is lost — restore brings everything back." />
      {error && <Alert severity="error">{error}</Alert>}
      {items && items.length === 0 && (
        <EmptyState title="Nothing has been deleted" description="When you delete a course, project or assignment, it waits here." />
      )}
      <Stack spacing={1.5}>
        {items?.map((it) => {
          const { label, Icon } = KIND[it.kind];
          return (
            <Paper key={it.id} variant="outlined" sx={{ p: 2 }}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "center" } }}>
                <Icon color="action" />
                <Stack sx={{ flexGrow: 1, minWidth: 0 }} spacing={0.25}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                    <Typography sx={{ fontWeight: 600 }} noWrap>{it.title}</Typography>
                    <Chip size="small" label={label} variant="outlined" />
                  </Stack>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {it.course_title && <>in {it.course_title} · </>}
                    {it.summary && <>{it.summary} · </>}
                    deleted {new Date(it.deleted_at).toLocaleString()}{it.deleted_by_name ? ` by ${it.deleted_by_name}` : ""}
                    {it.can_purge && it.owner_name ? ` · teacher: ${it.owner_name}` : ""}
                  </Typography>
                </Stack>
                <Stack direction="row" spacing={1}>
                  <Button size="small" variant="contained" startIcon={<RestoreFromTrashRoundedIcon />} disabled={busy}
                    onClick={() => restore(it)}>
                    Restore
                  </Button>
                  {it.can_purge && (
                    <Button size="small" color="error" startIcon={<DeleteForeverRoundedIcon />} disabled={busy}
                      onClick={() => { setPurgeItem(it); setTyped(""); }}>
                      Delete forever
                    </Button>
                  )}
                </Stack>
              </Stack>
            </Paper>
          );
        })}
      </Stack>

      <Dialog open={Boolean(purgeItem)} onClose={() => !busy && setPurgeItem(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Delete forever?</DialogTitle>
        <DialogContent dividers>
          <Alert severity="error" sx={{ mb: 2 }}>
            This can't be undone. Everything inside goes too{purgeItem?.summary ? ` (${purgeItem.summary})` : ""}
            {purgeItem?.kind === "course" && " — including enrolments, grades and files"}.
          </Alert>
          <Typography variant="body2" sx={{ mb: 1 }}>Type <strong>{purgeItem?.title}</strong> to confirm:</Typography>
          <TextField fullWidth size="small" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPurgeItem(null)} disabled={busy}>Cancel</Button>
          <Button color="error" variant="contained" disabled={busy || typed.trim() !== purgeItem?.title} onClick={purge}>
            Delete forever
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={Boolean(snack)} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
      </Snackbar>
    </>
  );
}
