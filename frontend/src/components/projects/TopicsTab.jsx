/**
 * TopicsTab — the topic race + own ideas.
 *
 * Student:
 *   - countdown until picking opens (synced to the SERVER clock, not the PC's)
 *   - topic cards with spots left, live updates (every 3s during the race)
 *   - claim (first come, first served) / release
 *   - propose own idea → pending → approved / rejected with the teacher's comment
 * Teacher:
 *   - add topics (one per line, with capacity), edit capacity, delete free topics
 *   - review proposals (approve / reject with comment)
 *   - teams without a topic, lock / unlock choices
 *
 * Props: project
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Paper,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import TimerRoundedIcon from "@mui/icons-material/TimerRounded";
import EmojiEventsRoundedIcon from "@mui/icons-material/EmojiEventsRounded";
import LightbulbRoundedIcon from "@mui/icons-material/LightbulbRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import HourglassTopRoundedIcon from "@mui/icons-material/HourglassTopRounded";
import CancelRoundedIcon from "@mui/icons-material/CancelRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import LockOpenRoundedIcon from "@mui/icons-material/LockOpenRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import UndoRoundedIcon from "@mui/icons-material/UndoRounded";

import { apiError } from "../../api/gradebooks";
import {
  addTopics,
  claimTopic,
  deleteTopic,
  editTopic,
  getTopics,
  lockTopics,
  proposeTopic,
  releaseTopic,
  reviewProposal,
  withdrawProposal,
} from "../../api/projects";
import usePolling from "../../hooks/usePolling";
import { PageSkeleton, Section } from "../ui";

const pad = (n) => String(n).padStart(2, "0");

/** Countdown that trusts the server's clock (offset computed from server_now). */
function Countdown({ opensAt, offsetMs, onOpen }) {
  const [, tick] = useState(0);
  const lastFire = useRef(0);
  useEffect(() => {
    const id = setInterval(() => tick((t) => t + 1), 250);
    return () => clearInterval(id);
  }, []);
  const left = new Date(opensAt).getTime() - (Date.now() + offsetMs);
  // At zero, ask the server; repeat every second until it confirms "open"
  // (this component disappears as soon as it does).
  useEffect(() => {
    if (left <= 0 && Date.now() - lastFire.current > 1000) {
      lastFire.current = Date.now();
      onOpen();
    }
  });
  const s = Math.max(0, Math.floor(left / 1000));
  const d = Math.floor(s / 86400);
  const hms = `${pad(Math.floor((s % 86400) / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  return (
    <Typography sx={{ fontFamily: "monospace", fontSize: { xs: 34, sm: 48 }, fontWeight: 800, letterSpacing: 2, lineHeight: 1.1 }}>
      {d > 0 && `${d}d `}{hms}
    </Typography>
  );
}

const STATUS = {
  pending: { color: "warning", icon: <HourglassTopRoundedIcon fontSize="small" />, label: "Waiting for approval" },
  approved: { color: "success", icon: <CheckCircleRoundedIcon fontSize="small" />, label: "Approved" },
  rejected: { color: "error", icon: <CancelRoundedIcon fontSize="small" />, label: "Needs changes" },
  withdrawn: { color: "default", icon: <UndoRoundedIcon fontSize="small" />, label: "Withdrawn" },
};

export default function TopicsTab({ project }) {
  const [data, setData] = useState(null);
  const [offset, setOffset] = useState(0); // server clock − browser clock
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // id of the topic being claimed, or "x"
  const [snack, setSnack] = useState(null);
  const [propose, setPropose] = useState({ title: "", description: "" });
  const [bulk, setBulk] = useState("");
  const [bulkCap, setBulkCap] = useState("1");
  const [editT, setEditT] = useState(null);
  const [rejectT, setRejectT] = useState(null);
  const [comment, setComment] = useState("");

  const apply = (d) => {
    setData(d);
    setOffset(new Date(d.server_now).getTime() - Date.now());
  };

  const load = useCallback(async () => {
    try {
      apply(await getTopics(project.id));
      setError(null);
    } catch (err) {
      setError(apiError(err, "Could not load the topics."));
    } finally {
      setLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    load();
  }, [load]);

  // Fast refresh while the race is on and I still need a topic; slow otherwise.
  const racing = data && !data.can_manage && data.is_open && data.can_claim;
  usePolling(load, racing ? 3_000 : 15_000);

  async function run(key, fn, success) {
    setBusy(key);
    try {
      apply(await fn());
      if (success) setSnack({ severity: "success", message: success });
      return true;
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Action failed.") });
      await load();
      return false;
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <PageSkeleton variant="list" />;
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data.topics_enabled && !data.allow_custom_topics)
    return <Alert severity="info">This project doesn't use topics — every team works on the same brief.</Alert>;

  const TopicCard = ({ t, student }) => {
    const full = t.spots_left === 0;
    const pct = (t.taken_count / t.capacity) * 100;
    return (
      <Paper
        variant="outlined"
        sx={(th) => ({
          p: 2.25, display: "flex", flexDirection: "column", gap: 1,
          borderColor: t.is_mine ? "success.main" : "divider", borderWidth: t.is_mine ? 2 : 1,
          bgcolor: t.is_mine ? alpha(th.palette.success.main, 0.05) : full ? alpha(th.palette.text.primary, 0.03) : "background.paper",
          opacity: full && !t.is_mine && student ? 0.7 : 1,
        })}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
          <Typography sx={{ fontWeight: 700, flexGrow: 1 }}>{t.title}</Typography>
          {t.is_mine ? (
            <Chip size="small" color="success" icon={<CheckCircleRoundedIcon />} label="Yours" />
          ) : full ? (
            <Chip size="small" icon={<LockRoundedIcon />} label="Taken" />
          ) : (
            <Chip size="small" color="primary" variant="outlined" label={t.capacity === 1 ? "1 spot" : `${t.spots_left} of ${t.capacity} left`} />
          )}
        </Stack>
        {t.description && <Typography variant="body2" sx={{ color: "text.secondary" }}>{t.description}</Typography>}
        {t.capacity > 1 && <LinearProgress variant="determinate" value={pct} sx={{ height: 5, borderRadius: 3 }} />}
        {t.taken_by.length > 0 && (
          <Typography variant="caption" sx={{ color: "text.secondary" }}>Taken by: {t.taken_by.join(", ")}</Typography>
        )}
        <Box sx={{ flexGrow: 1 }} />
        {student && !t.is_mine && (
          <Button
            variant="contained"
            disabled={!data.can_claim || full || Boolean(busy)}
            onClick={() => {
              const waiting = data.my_proposals.find((p) => p.status === "pending");
              if (waiting && !window.confirm(`Your idea "${waiting.title}" is still waiting for approval. Claiming "${t.title}" withdraws it. Continue?`)) return;
              run(t.id, () => claimTopic(t.id), `"${t.title}" is yours!`);
            }}
          >
            {busy === t.id ? <CircularProgress size={20} color="inherit" /> : full ? "No spots left" : "Claim"}
          </Button>
        )}
        {!student && (
          <Stack direction="row" spacing={0.5} sx={{ justifyContent: "flex-end" }}>
            <Tooltip title="Edit"><IconButton size="small" onClick={() => setEditT({ ...t, capacity: String(t.capacity), description: t.description || "" })}><EditRoundedIcon fontSize="small" /></IconButton></Tooltip>
            <Tooltip title={t.taken_count ? "Taken — can't delete" : "Delete"}>
              <span>
                <IconButton size="small" color="error" disabled={t.taken_count > 0 || Boolean(busy)}
                  onClick={() => window.confirm(`Delete "${t.title}"?`) && run("x", () => deleteTopic(t.id), "Topic deleted.")}>
                  <DeleteOutlineRoundedIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
        )}
      </Paper>
    );
  };

  const grid = { display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", lg: "repeat(3, 1fr)" } };
  const ProposalBox = ({ p, teacher }) => {
    const st = STATUS[p.status];
    return (
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5, flexWrap: "wrap", gap: 0.5 }}>
          <Typography sx={{ fontWeight: 700, flexGrow: 1 }}>{p.title}</Typography>
          <Chip size="small" color={st.color} icon={st.icon} label={st.label} />
        </Stack>
        {teacher && <Typography variant="caption" sx={{ color: "text.secondary" }}>by {p.team_name} · {new Date(p.created_at).toLocaleString()}</Typography>}
        <Typography variant="body2" sx={{ color: "text.secondary", whiteSpace: "pre-wrap", mt: 0.5 }}>{p.description}</Typography>
        {p.review_comment && (
          <Alert severity={p.status === "approved" ? "success" : "warning"} variant="outlined" sx={{ mt: 1, py: 0 }}>
            Teacher: {p.review_comment}
          </Alert>
        )}
        {teacher && p.status === "pending" && (
          <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
            <Button size="small" variant="contained" color="success" disabled={Boolean(busy)}
              onClick={() => run("x", () => reviewProposal(p.id, true), `Approved "${p.title}".`)}>Approve</Button>
            <Button size="small" color="error" disabled={Boolean(busy)} onClick={() => { setRejectT(p); setComment(""); }}>Reject…</Button>
          </Stack>
        )}
        {!teacher && p.status === "pending" && data.is_leader && (
          <Button size="small" sx={{ mt: 1 }} disabled={Boolean(busy)}
            onClick={() => run("x", () => withdrawProposal(p.id), "Idea withdrawn.")}>Withdraw</Button>
        )}
      </Paper>
    );
  };

  // ============================ TEACHER ============================
  if (data.can_manage) {
    const pending = data.proposals.filter((p) => p.status === "pending");
    return (
      <Stack spacing={3}>
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ alignItems: { md: "center" }, justifyContent: "space-between" }}>
            <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
              {data.topics_enabled && (
                <Chip icon={<TimerRoundedIcon />} label={data.is_open ? "Picking is open" : `Opens ${new Date(data.opens_at).toLocaleString()}`} color={data.is_open ? "success" : "default"} />
              )}
              <Chip label={`${data.teams_without_topic.length} teams without a topic`} color={data.teams_without_topic.length ? "warning" : "success"} variant="outlined" />
              {pending.length > 0 && <Chip color="warning" label={`${pending.length} idea(s) to review`} />}
              {data.allow_custom_topics && data.ideas_close_at && (
                <Chip icon={<LightbulbRoundedIcon />} variant="outlined"
                  label={data.ideas_closed ? "Own ideas closed" : `Ideas until ${new Date(data.ideas_close_at).toLocaleString()}`} />
              )}
            </Stack>
            <Button size="small" variant={data.locked ? "outlined" : "contained"} startIcon={data.locked ? <LockOpenRoundedIcon /> : <LockRoundedIcon />}
              disabled={Boolean(busy)} onClick={() => run("x", () => lockTopics(project.id, !data.locked), data.locked ? "Topic choices unlocked." : "Topic choices locked.")}>
              {data.locked ? "Unlock choices" : "Lock choices"}
            </Button>
          </Stack>
          {data.teams_without_topic.length > 0 && (
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>
              Without a topic: {data.teams_without_topic.join(", ")}
            </Typography>
          )}
        </Paper>

        {pending.length > 0 && data.topics_enabled && !data.is_open && (
          <Alert severity="warning" icon={<HourglassTopRoundedIcon />}>
            {pending.length} idea{pending.length > 1 ? "s are" : " is"} waiting for your decision. Review {pending.length > 1 ? "them" : "it"} before
            the race starts{data.opens_at ? ` (${new Date(data.opens_at).toLocaleString()})` : ""} so those teams know whether they need to race.
          </Alert>
        )}

        {data.allow_custom_topics && (
          <Section title={`Own ideas${pending.length ? ` · ${pending.length} waiting` : ""}`} icon={<LightbulbRoundedIcon color="primary" />}>
            {data.proposals.length === 0 ? (
              <Typography sx={{ color: "text.secondary" }}>No ideas proposed yet.</Typography>
            ) : (
              <Box sx={{ ...grid, gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" } }}>
                {data.proposals.map((p) => <ProposalBox key={p.id} p={p} teacher />)}
              </Box>
            )}
          </Section>
        )}

        {data.topics_enabled && (
          <Section title={`Topic list (${data.topics.length})`} icon={<EmojiEventsRoundedIcon color="primary" />}>
            <Paper variant="outlined" sx={{ p: 2, mb: 2.5, bgcolor: "background.default" }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>Add topics — one per line</Typography>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: { sm: "flex-start" } }}>
                <TextField multiline minRows={3} fullWidth size="small" value={bulk} onChange={(e) => setBulk(e.target.value)}
                  placeholder={"Library management system\nHospital appointments\nOnline food ordering"} />
                <Stack spacing={1} sx={{ minWidth: 170 }}>
                  <TextField label="Teams per topic" type="number" size="small" value={bulkCap} onChange={(e) => setBulkCap(e.target.value)}
                    slotProps={{ htmlInput: { min: 1, max: 50 } }} helperText="1 = only one team" />
                  <Button variant="contained" startIcon={<AddRoundedIcon />} disabled={!bulk.trim() || Boolean(busy) || !(Number(bulkCap) >= 1)}
                    onClick={async () => {
                      const topics = bulk.split("\n").map((l) => l.trim()).filter((l) => l.length >= 2).map((title) => ({ title, capacity: Number(bulkCap) }));
                      if (await run("x", () => addTopics(project.id, topics), `${topics.length} topic(s) added.`)) setBulk("");
                    }}>
                    Add
                  </Button>
                </Stack>
              </Stack>
            </Paper>
            {data.topics.length === 0 ? (
              <Typography sx={{ color: "text.secondary" }}>No topics yet.</Typography>
            ) : (
              <Box sx={grid}>{data.topics.map((t) => <TopicCard key={t.id} t={t} />)}</Box>
            )}
          </Section>
        )}

        {/* edit topic */}
        <Dialog open={Boolean(editT)} onClose={() => setEditT(null)} maxWidth="xs" fullWidth>
          <DialogTitle>Edit topic</DialogTitle>
          <DialogContent dividers>
            {editT && (
              <Stack spacing={2} sx={{ pt: 1 }}>
                <TextField label="Title" value={editT.title} onChange={(e) => setEditT({ ...editT, title: e.target.value })} fullWidth />
                <TextField label="Description (optional)" value={editT.description} multiline minRows={2}
                  onChange={(e) => setEditT({ ...editT, description: e.target.value })} fullWidth />
                <TextField label="Teams per topic" type="number" value={editT.capacity} onChange={(e) => setEditT({ ...editT, capacity: e.target.value })}
                  helperText={`${editT.taken_count} already taken`} slotProps={{ htmlInput: { min: Math.max(1, editT.taken_count), max: 50 } }} />
              </Stack>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setEditT(null)}>Cancel</Button>
            <Button variant="contained" disabled={Boolean(busy)} onClick={async () => {
              if (await run("x", () => editTopic(editT.id, { title: editT.title, description: editT.description || null, capacity: Number(editT.capacity) }), "Topic updated.")) setEditT(null);
            }}>Save</Button>
          </DialogActions>
        </Dialog>

        {/* reject */}
        <Dialog open={Boolean(rejectT)} onClose={() => setRejectT(null)} maxWidth="xs" fullWidth>
          <DialogTitle>Reject "{rejectT?.title}"?</DialogTitle>
          <DialogContent dividers>
            <TextField autoFocus fullWidth multiline minRows={3} label="What should they change?" value={comment}
              onChange={(e) => setComment(e.target.value)} placeholder="e.g. Too simple — add online payments and reports." />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setRejectT(null)}>Cancel</Button>
            <Button color="error" variant="contained" disabled={!comment.trim() || Boolean(busy)} onClick={async () => {
              if (await run("x", () => reviewProposal(rejectT.id, false, comment.trim()), "Sent back to the team.")) setRejectT(null);
            }}>Reject</Button>
          </DialogActions>
        </Dialog>

        <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
          {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
        </Snackbar>
      </Stack>
    );
  }

  // ============================ STUDENT ============================
  const pendingMine = data.my_proposals.find((p) => p.status === "pending");
  return (
    <Stack spacing={3}>
      {!data.my_team_id && (
        <Alert severity="warning">You need a team before picking a topic — go to the Teams tab.</Alert>
      )}
      {data.locked && <Alert severity="info" icon={<LockRoundedIcon />}>Topic choices are locked by the teacher.</Alert>}

      {/* my topic status */}
      {data.my_topic ? (
        <Paper variant="outlined" sx={(t) => ({ p: 3, borderColor: "success.main", bgcolor: alpha(t.palette.success.main, 0.06) })}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
            <CheckCircleRoundedIcon color="success" sx={{ fontSize: 36 }} />
            <Box sx={{ flexGrow: 1 }}>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {data.my_team_name}'s topic {data.my_topic.kind === "proposal" && "· your own idea (approved)"}
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 700 }}>{data.my_topic.title}</Typography>
            </Box>
            {data.my_topic.kind === "listed" && !data.locked && (
              <Button size="small" color="inherit" disabled={Boolean(busy)}
                onClick={() => window.confirm("Give this topic back? Another team may take it.") && run("x", () => releaseTopic(project.id), "Topic released.")}>
                Release
              </Button>
            )}
          </Stack>
        </Paper>
      ) : pendingMine ? (
        <Alert severity="warning" icon={<HourglassTopRoundedIcon />}>
          Your idea <strong>"{pendingMine.title}"</strong> is waiting for the teacher's approval — you'll get an email with the answer.
          {data.topics_enabled && " If the race starts before that, you can still race: claiming a topic withdraws your idea."}
        </Alert>
      ) : (
        data.my_team_id && (
          <Alert severity="info">Your team doesn't have a topic yet. You can't submit milestones until it does.</Alert>
        )
      )}

      {/* race */}
      {data.topics_enabled && (
        <Section title="Topic list" icon={<EmojiEventsRoundedIcon color="primary" />}>
          {!data.is_open && data.opens_at && (
            <Paper variant="outlined" sx={(t) => ({ p: 3, mb: 2.5, textAlign: "center", bgcolor: alpha(t.palette.primary.main, 0.05), borderColor: "primary.main" })}>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "center", color: "primary.main", mb: 1 }}>
                <TimerRoundedIcon />
                <Typography sx={{ fontWeight: 600 }}>Picking opens in</Typography>
              </Stack>
              <Countdown opensAt={data.opens_at} offsetMs={offset} onOpen={load} />
              <Typography variant="body2" sx={{ color: "text.secondary", mt: 1 }}>
                {new Date(data.opens_at).toLocaleString([], { dateStyle: "full", timeStyle: "short" })} · everyone starts at the same moment — first come, first served.
              </Typography>
            </Paper>
          )}
          {data.is_open && data.can_claim && (
            <Alert severity="success" icon={<EmojiEventsRoundedIcon />} sx={{ mb: 2 }}>
              Picking is open! The list updates live — claim a topic before it's gone.
            </Alert>
          )}
          {data.topics.length === 0 ? (
            <Typography sx={{ color: "text.secondary" }}>The teacher hasn't added topics yet.</Typography>
          ) : (
            <Box sx={grid}>{data.topics.map((t) => <TopicCard key={t.id} t={t} student />)}</Box>
          )}
        </Section>
      )}

      {/* own idea */}
      {data.allow_custom_topics && data.my_team_id && (
        <Section title="Propose your own idea" icon={<LightbulbRoundedIcon color="primary" />}>
          {data.can_propose && (
            <Stack spacing={1.5} sx={{ mb: data.my_proposals.length ? 2.5 : 0 }}>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Your teacher must approve it before you can start.
                {data.ideas_close_at && <> Send it before <strong>{new Date(data.ideas_close_at).toLocaleString()}</strong>.</>}
              </Typography>
              <TextField label="Title" size="small" value={propose.title} onChange={(e) => setPropose({ ...propose, title: e.target.value })}
                slotProps={{ htmlInput: { maxLength: 120 } }} />
              <TextField label="Describe your idea" multiline minRows={3} value={propose.description}
                onChange={(e) => setPropose({ ...propose, description: e.target.value })}
                helperText="What will you build? What makes it a good project? (at least 10 characters)" slotProps={{ htmlInput: { maxLength: 2000 } }} />
              <Box>
                <Button variant="contained" disabled={propose.title.trim().length < 3 || propose.description.trim().length < 10 || Boolean(busy)}
                  onClick={async () => {
                    if (await run("x", () => proposeTopic(project.id, propose.title.trim(), propose.description.trim()), "Idea sent to your teacher."))
                      setPropose({ title: "", description: "" });
                  }}>
                  Send for approval
                </Button>
              </Box>
            </Stack>
          )}
          {data.my_proposals.length > 0 && (
            <Stack spacing={1.5}>{data.my_proposals.map((p) => <ProposalBox key={p.id} p={p} />)}</Stack>
          )}
          {!data.can_propose && data.my_proposals.length === 0 && (
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              {data.my_topic ? "Your team already has a topic."
                : data.ideas_closed ? `The deadline for own ideas passed on ${new Date(data.ideas_close_at).toLocaleString()} — pick a topic from the list.`
                : !data.is_leader ? "Only your team leader can send your team's idea."
                : "Proposals are closed right now."}
            </Typography>
          )}
        </Section>
      )}

      <Snackbar open={Boolean(snack)} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
      </Snackbar>
    </Stack>
  );
}
