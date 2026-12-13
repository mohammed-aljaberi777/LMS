/**
 * TeamTab — teams of a project.
 *
 * Student:  my team (members, leader, invite code, rename, leave)
 *           or create / join with a code (self-formed projects)
 *           + the other teams (names + members only)
 * Teacher:  every team, unassigned students, move students between teams,
 *           create / delete teams, random placement, lock / unlock.
 *
 * Props: project
 */

import { useCallback, useEffect, useState } from "react";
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
  Menu,
  MenuItem,
  Paper,
  Select,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import GroupAddRoundedIcon from "@mui/icons-material/GroupAddRounded";
import LoginRoundedIcon from "@mui/icons-material/LoginRounded";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import LockOpenRoundedIcon from "@mui/icons-material/LockOpenRounded";
import CasinoRoundedIcon from "@mui/icons-material/CasinoRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import PersonRoundedIcon from "@mui/icons-material/PersonRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import UploadFileRoundedIcon from "@mui/icons-material/UploadFileRounded";
import MoreVertRoundedIcon from "@mui/icons-material/MoreVertRounded";
import PersonRemoveRoundedIcon from "@mui/icons-material/PersonRemoveRounded";

import { apiError } from "../../api/gradebooks";
import {
  createTeam,
  deleteTeam,
  getTeams,
  joinTeam,
  leaveTeam,
  lockTeams,
  moveStudent,
  newInviteCode,
  randomizeTeams,
  renameTeam,
  setTeamRoles,
  teacherCreateTeam,
} from "../../api/projects";
import usePolling from "../../hooks/usePolling";
import { useAuth } from "../../auth/AuthContext";
import { initials } from "../../utils/time";
import { PageSkeleton } from "../ui";

function MemberRow({ m, action }) {
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", py: 0.75 }}>
      <Avatar sx={{ width: 30, height: 30, fontSize: 12, bgcolor: m.is_leader ? "primary.main" : "grey.500" }}>{initials(m.name)}</Avatar>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
          <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>{m.name}</Typography>
          {m.is_leader && (
            <Tooltip title="Team leader">
              <StarRoundedIcon sx={{ fontSize: 15, color: "warning.main" }} />
            </Tooltip>
          )}
          {m.is_submitter && (
            <Tooltip title="Responsible for submissions — the only one who uploads the team's work">
              <UploadFileRoundedIcon sx={{ fontSize: 15, color: "primary.main" }} />
            </Tooltip>
          )}
        </Stack>
        {m.email && <Typography variant="caption" sx={{ color: "text.secondary" }} noWrap>{m.email}</Typography>}
      </Box>
      {action}
    </Stack>
  );
}

/** ⋮ menu on a member: make leader / make submitter (+ remove, for the teacher). */
function RoleMenu({ m, team, busy, onRoles, onRemove }) {
  const [anchor, setAnchor] = useState(null);
  const close = () => setAnchor(null);
  const items = [];
  if (!m.is_leader) items.push(
    <MenuItem key="l" onClick={() => { close(); window.confirm(`Make ${m.name} the leader of "${team.name}"?`) && onRoles(team.id, { leaderId: m.id }); }}>
      <StarRoundedIcon fontSize="small" sx={{ mr: 1, color: "warning.main" }} /> Make leader
    </MenuItem>);
  if (!m.is_submitter) items.push(
    <MenuItem key="s" onClick={() => { close(); onRoles(team.id, { submitterId: m.id }); }}>
      <UploadFileRoundedIcon fontSize="small" sx={{ mr: 1, color: "primary.main" }} /> Make responsible for submissions
    </MenuItem>);
  if (onRemove) items.push(
    <MenuItem key="r" sx={{ color: "error.main" }} onClick={() => { close(); window.confirm(`Remove ${m.name} from "${team.name}"?`) && onRemove(m.id); }}>
      <PersonRemoveRoundedIcon fontSize="small" sx={{ mr: 1 }} /> Remove from team
    </MenuItem>);
  if (!items.length) return null;
  return (
    <>
      <IconButton size="small" disabled={busy} onClick={(e) => setAnchor(e.currentTarget)}><MoreVertRoundedIcon fontSize="small" /></IconButton>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={close}>{items}</Menu>
    </>
  );
}

function CapacityChip({ team, max, min }) {
  const over = team.member_count > max;
  const color = team.below_min ? "warning" : over ? "info" : team.is_full ? "success" : "default";
  const tip = team.below_min
    ? `Needs at least ${min} members`
    : over
      ? `${team.member_count - max} over the limit — added by the teacher because the class didn't divide evenly`
      : team.is_full ? "Team is full" : `Room for ${max - team.member_count} more`;
  return (
    <Tooltip title={tip}>
      <Chip size="small" color={color} variant={color === "default" ? "outlined" : "filled"} label={`${team.member_count} / ${max}`} />
    </Tooltip>
  );
}

export default function TeamTab({ project }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [snack, setSnack] = useState(null);
  const [newName, setNewName] = useState("");
  const [code, setCode] = useState("");
  const [rename, setRename] = useState(null); // { id, name }
  const [teacherNew, setTeacherNew] = useState(false);
  const [leftover, setLeftover] = useState(0); // students left without a team after "Randomize"

  const load = useCallback(async () => {
    try {
      setData(await getTeams(project.id));
      setError(null);
    } catch (err) {
      setError(apiError(err, "Could not load the teams."));
    } finally {
      setLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    load();
  }, [load]);
  // Teams change while students form them — refresh quietly.
  usePolling(load, 15_000);

  async function run(fn, success) {
    setBusy(true);
    try {
      setData(await fn());
      if (success) setSnack({ severity: "success", message: success });
      return true;
    } catch (err) {
      setSnack({ severity: "error", message: apiError(err, "Action failed.") });
      await load();
      return false;
    } finally {
      setBusy(false);
    }
  }

  const changeRoles = (teamId, roles) =>
    run(() => setTeamRoles(teamId, roles), roles.leaderId ? "New leader set — the team has been notified." : "Submitter changed — the team has been notified.");

  if (loading) return <PageSkeleton variant="list" />;
  if (error) return <Alert severity="error">{error}</Alert>;

  const myTeam = data.teams.find((t) => t.id === data.my_team_id);
  const others = data.teams.filter((t) => t.id !== data.my_team_id);
  const meIsLeader = Boolean(myTeam?.members.some((m) => m.is_leader && m.id === user?.id));

  // ============================ INDIVIDUAL ============================
  if (data.is_individual && !data.can_manage)
    return (
      <Alert severity="info" icon={<PersonRoundedIcon />}>
        This is an <strong>individual project</strong> — you work on your own. No team needed.
      </Alert>
    );

  // ============================ TEACHER ============================
  if (data.can_manage) {
    const teamOptions = data.teams.map((t) => ({
      id: t.id, name: t.name, count: t.member_count, label: `${t.name} (${t.member_count}/${data.team_max})`,
      full: t.member_count >= data.team_max,
      closed: t.member_count > data.team_max, // already has its one extra member
    }));
    // Teams that can still take ONE extra member, and how many students are waiting.
    const plusOneRoom = data.teams.filter((t) => t.member_count <= data.team_max).length;
    // Full teams stay selectable: the teacher may add a leftover student as an extra member (after confirming).
    const moveTo = (studentId, teamId) => {
      const o = teamOptions.find((x) => x.id === teamId);
      if (o?.full) {
        const ok = window.confirm(`"${o.name}" is full (${o.count}/${data.team_max}). Add this student as one extra member (#${o.count + 1})?`);
        if (!ok) return;
        return run(() => moveStudent(project.id, studentId, teamId, true), `Added to "${o.name}" as an extra member.`);
      }
      return run(() => moveStudent(project.id, studentId, teamId || null), "Student moved.");
    };
    const MoveSelect = ({ studentId, currentTeamId }) => (
      <Select
        size="small"
        value={currentTeamId || ""}
        displayEmpty
        disabled={busy}
        onChange={(e) => moveTo(studentId, e.target.value)}
        sx={{ minWidth: 170, fontSize: 13 }}
      >
        <MenuItem value=""><em>Unassigned</em></MenuItem>
        {teamOptions.map((o) => (
          <MenuItem key={o.id} value={o.id} disabled={o.closed && o.id !== currentTeamId}>
            {o.label}{o.id !== currentTeamId ? (o.closed ? " · no more room" : o.full ? " · full (+1 allowed)" : "") : ""}
          </MenuItem>
        ))}
      </Select>
    );

    async function randomize() {
      if (!window.confirm(`Place the ${data.unassigned.length} unassigned students into teams of ${data.team_min === data.team_max ? data.team_max : `${data.team_min}–${data.team_max}`} at random?`)) return;
      setBusy(true);
      try {
        const res = await randomizeTeams(project.id, "full");
        setData(res);
        if (res.unassigned.length) setLeftover(res.unassigned.length); // didn't divide evenly → teacher chooses
        else setSnack({ severity: "success", message: "Students placed at random — they've been notified." });
      } catch (err) {
        setSnack({ severity: "error", message: apiError(err, "Action failed.") });
        await load();
      } finally {
        setBusy(false);
      }
    }

    if (data.is_individual)
      return (
        <Alert severity="info" icon={<PersonRoundedIcon />}>
          Individual project — each of your {data.teams.length} students works on their own (one personal "team" each).
        </Alert>
      );

    const belowMin = data.teams.filter((t) => t.below_min).length;
    return (
      <Stack spacing={2.5}>
        {/* toolbar */}
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ alignItems: { md: "center" }, justifyContent: "space-between" }}>
            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
              <Chip label={`${data.teams.length} teams`} />
              <Chip label={`${data.unassigned.length} without a team`} color={data.unassigned.length ? "warning" : "success"} variant="outlined" />
              {belowMin > 0 && <Chip icon={<WarningAmberRoundedIcon />} label={`${belowMin} below ${data.team_min} members`} color="warning" variant="outlined" />}
              {data.locked && <Chip icon={<LockRoundedIcon />} label="Locked" />}
            </Stack>
            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
              <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => setTeacherNew(true)}>New team</Button>
              <Button size="small" variant="outlined" startIcon={<CasinoRoundedIcon />} disabled={busy || !data.unassigned.length}
                onClick={randomize}>
                Randomize unassigned
              </Button>
              <Button size="small" variant={data.locked ? "outlined" : "contained"} disabled={busy}
                startIcon={data.locked ? <LockOpenRoundedIcon /> : <LockRoundedIcon />}
                onClick={() => run(() => lockTeams(project.id, !data.locked), data.locked ? "Teams unlocked." : "Teams locked — students can't change them now.")}>
                {data.locked ? "Unlock teams" : "Lock teams"}
              </Button>
            </Stack>
          </Stack>
          {data.lock_reason && !project.teams_locked && (
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>{data.lock_reason}</Typography>
          )}
        </Paper>

        {/* unassigned */}
        {data.unassigned.length > 0 && (
          <Paper variant="outlined" sx={(t) => ({ p: 2.5, borderColor: "warning.main", bgcolor: alpha(t.palette.warning.main, 0.04) })}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
              <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>Without a team ({data.unassigned.length})</Typography>
              <Button size="small" startIcon={<CasinoRoundedIcon />} disabled={busy}
                onClick={() => setLeftover(data.unassigned.length)}>
                Place them…
              </Button>
            </Stack>
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 1 }}>
              Or pick a team for each student below{project.teams_lock_at ? " — anyone still here when the teams deadline passes is placed at random automatically" : ""}.
            </Typography>
            {data.unassigned.map((s) => (
              <MemberRow key={s.id} m={{ ...s, is_leader: false }} action={<MoveSelect studentId={s.id} currentTeamId={null} />} />
            ))}
          </Paper>
        )}

        {/* teams */}
        {data.teams.length === 0 ? (
          <Paper variant="outlined" sx={{ p: 4, textAlign: "center", color: "text.secondary" }}>
            No teams yet. {project.formation === "self" ? "Students will create them with invite codes — or" : "Create teams or"} use “Randomize”.
          </Paper>
        ) : (
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)", xl: "repeat(3, 1fr)" } }}>
            {data.teams.map((t) => (
              <Paper key={t.id} variant="outlined" sx={{ p: 2 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
                  <Typography sx={{ fontWeight: 600, flexGrow: 1 }} noWrap>{t.name}</Typography>
                  <CapacityChip team={t} max={data.team_max} min={data.team_min} />
                  <Tooltip title="Rename"><IconButton size="small" onClick={() => setRename({ id: t.id, name: t.name })}><EditRoundedIcon fontSize="small" /></IconButton></Tooltip>
                  <Tooltip title="Delete team">
                    <IconButton size="small" color="error" disabled={busy}
                      onClick={() => window.confirm(`Delete "${t.name}"? Its members become unassigned.`) && run(() => deleteTeam(t.id), "Team deleted.")}>
                      <DeleteOutlineRoundedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
                {t.invite_code && <Typography variant="caption" sx={{ color: "text.secondary" }}>Invite code: <strong>{t.invite_code}</strong></Typography>}
                {t.members.length === 0 ? (
                  <Typography variant="body2" sx={{ color: "text.disabled", py: 1 }}>No members</Typography>
                ) : (
                  t.members.map((m) => (
                    <MemberRow key={m.id} m={m} action={
                      <Stack direction="row" sx={{ alignItems: "center" }}>
                        <MoveSelect studentId={m.id} currentTeamId={t.id} />
                        <RoleMenu m={m} team={t} busy={busy} onRoles={changeRoles}
                          onRemove={(sid) => run(() => moveStudent(project.id, sid, null), "Student removed — they've been notified.")} />
                      </Stack>
                    } />
                  ))
                )}
              </Paper>
            ))}
          </Box>
        )}

        {/* leftovers after Randomize: the class didn't divide evenly */}
        <Dialog open={leftover > 0} onClose={() => setLeftover(0)} maxWidth="xs" fullWidth>
          <DialogTitle>{leftover} student{leftover > 1 ? "s" : ""} left without a team</DialogTitle>
          <DialogContent dividers>
            <Typography variant="body2" sx={{ mb: 2 }}>
              {leftover} student{leftover > 1 ? "s don't" : " doesn't"} make a full team of{" "}
              {data.team_min === data.team_max ? data.team_max : `${data.team_min}–${data.team_max}`}. What should happen?
            </Typography>
            <Stack spacing={1.25}>
              {plusOneRoom > 0 && (
                <Button variant="contained" startIcon={<CasinoRoundedIcon />} disabled={busy} sx={{ justifyContent: "flex-start", textAlign: "left" }}
                  onClick={async () => { if (await run(() => randomizeTeams(project.id, "plus_one"), "Added to random teams — they've been notified.")) setLeftover(0); }}>
                  {leftover <= plusOneRoom
                    ? `Add ${leftover > 1 ? "them" : "the student"} to random teams (one extra member per team)`
                    : `Add ${plusOneRoom} to random teams (one extra each) — ${leftover - plusOneRoom} stay without a team`}
                </Button>
              )}
              {(leftover > 1 || plusOneRoom === 0) && (
                <Button variant={plusOneRoom > 0 && leftover <= plusOneRoom ? "outlined" : "contained"} startIcon={<AddRoundedIcon />}
                  disabled={busy} sx={{ justifyContent: "flex-start", textAlign: "left" }}
                  onClick={async () => { if (await run(() => randomizeTeams(project.id, "small_team"), "Smaller team created — they've been notified.")) setLeftover(0); }}>
                  {`Make a smaller team of ${leftover}`}{leftover < data.team_min ? ` (below the minimum of ${data.team_min})` : ""}
                </Button>
              )}
              <Button variant="text" onClick={() => setLeftover(0)} sx={{ justifyContent: "flex-start" }}>
                I'll choose a team for each student myself
              </Button>
            </Stack>
            {project.teams_lock_at && (
              <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 2 }}>
                If you do nothing, they're placed automatically when the teams deadline passes (never more than one extra member per team).
              </Typography>
            )}
          </DialogContent>
        </Dialog>

        {/* new team (teacher) */}
        <Dialog open={teacherNew} onClose={() => setTeacherNew(false)} maxWidth="xs" fullWidth>
          <DialogTitle>New team</DialogTitle>
          <DialogContent dividers>
            <TextField autoFocus fullWidth label="Team name" value={newName} onChange={(e) => setNewName(e.target.value)}
              placeholder={`Team ${data.teams.length + 1}`} slotProps={{ htmlInput: { maxLength: 50 } }} />
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>
              Then move students into it with the dropdowns.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setTeacherNew(false)}>Cancel</Button>
            <Button variant="contained" disabled={busy} onClick={async () => {
              const ok = await run(() => teacherCreateTeam(project.id, newName.trim() || `Team ${data.teams.length + 1}`), "Team created.");
              if (ok) { setNewName(""); setTeacherNew(false); }
            }}>Create</Button>
          </DialogActions>
        </Dialog>

        <RenameDialog rename={rename} setRename={setRename} busy={busy}
          onSave={(id, name) => run(() => renameTeam(id, name), "Team renamed.")} />
        <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
          {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
        </Snackbar>
      </Stack>
    );
  }

  // ============================ STUDENT ============================

  return (
    <Stack spacing={2.5}>
      {data.locked && (
        <Alert severity="info" icon={<LockRoundedIcon />}>{data.lock_reason} Contact your teacher if you need a change.</Alert>
      )}

      {myTeam ? (
        <Paper variant="outlined" sx={(t) => ({ p: 3, borderColor: "primary.main", bgcolor: alpha(t.palette.primary.main, 0.03) })}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1.5 }}>
            <Typography variant="overline" sx={{ color: "text.secondary" }}>Your team</Typography>
          </Stack>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 2 }}>
            <Typography variant="h5" sx={{ fontWeight: 700, flexGrow: 1 }}>{myTeam.name}</Typography>
            <CapacityChip team={myTeam} max={data.team_max} min={data.team_min} />
            {data.can_self_organize && meIsLeader && (
              <Tooltip title="Rename team">
                <IconButton size="small" onClick={() => setRename({ id: myTeam.id, name: myTeam.name })}><EditRoundedIcon fontSize="small" /></IconButton>
              </Tooltip>
            )}
          </Stack>

          {myTeam.below_min && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              Your team needs at least {data.team_min} members — {data.team_min - myTeam.member_count} more to go.
              {data.formation === "self" && " Share the invite code with your classmates."}
            </Alert>
          )}

          {myTeam.invite_code && data.formation === "self" && (
            <Paper variant="outlined" sx={{ p: 2, mb: 2, display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
              <Box sx={{ flexGrow: 1 }}>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>Invite code — share it with your teammates</Typography>
                <Typography sx={{ fontFamily: "monospace", fontSize: 26, fontWeight: 800, letterSpacing: 4 }}>{myTeam.invite_code}</Typography>
              </Box>
              <Button size="small" startIcon={<ContentCopyRoundedIcon />}
                onClick={() => navigator.clipboard?.writeText(myTeam.invite_code).then(() => setSnack({ severity: "success", message: "Code copied." }))}>
                Copy
              </Button>
              {data.can_self_organize && meIsLeader && (
                <Tooltip title="Make a new code (the old one stops working)">
                  <Button size="small" startIcon={<RefreshRoundedIcon />} disabled={busy}
                    onClick={() => run(() => newInviteCode(myTeam.id), "New invite code created.")}>New code</Button>
                </Tooltip>
              )}
            </Paper>
          )}

          <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Members</Typography>
          {myTeam.members.map((m) => (
            <MemberRow key={m.id} m={m}
              action={meIsLeader && myTeam.members.length > 1 ? <RoleMenu m={m} team={myTeam} busy={busy} onRoles={changeRoles} /> : null} />
          ))}
          {myTeam.members.length > 1 && (
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>
              <StarRoundedIcon sx={{ fontSize: 13, verticalAlign: "middle", color: "warning.main" }} /> leader ·{" "}
              <UploadFileRoundedIcon sx={{ fontSize: 13, verticalAlign: "middle", color: "primary.main" }} /> uploads the team's work
              {meIsLeader && " — use ⋮ to hand over leadership or choose who submits."}
            </Typography>
          )}

          {data.can_self_organize && (
            <Button color="error" size="small" startIcon={<LogoutRoundedIcon />} sx={{ mt: 2 }} disabled={busy}
              onClick={() => window.confirm(`Leave "${myTeam.name}"?`) && run(() => leaveTeam(myTeam.id), "You left the team.")}>
              Leave team
            </Button>
          )}
        </Paper>
      ) : data.can_self_organize ? (
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <Paper variant="outlined" sx={{ p: 3, flex: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
              <GroupAddRoundedIcon color="primary" />
              <Typography variant="h6">Create a team</Typography>
            </Stack>
            <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
              You'll be the leader and get an invite code for your teammates ({data.team_min === data.team_max ? data.team_max : `${data.team_min}–${data.team_max}`} members).
            </Typography>
            <Stack direction="row" spacing={1}>
              <TextField size="small" fullWidth placeholder="Team name" value={newName} onChange={(e) => setNewName(e.target.value)}
                slotProps={{ htmlInput: { maxLength: 50 } }} />
              <Button variant="contained" disabled={busy || newName.trim().length < 2}
                onClick={async () => { if (await run(() => createTeam(project.id, newName.trim()), "Team created — share the invite code!")) setNewName(""); }}>
                Create
              </Button>
            </Stack>
          </Paper>
          <Paper variant="outlined" sx={{ p: 3, flex: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
              <LoginRoundedIcon color="primary" />
              <Typography variant="h6">Join a team</Typography>
            </Stack>
            <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>Ask a teammate for their team's invite code.</Typography>
            <Stack direction="row" spacing={1}>
              <TextField size="small" fullWidth placeholder="e.g. K7Q2XM" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
                slotProps={{ htmlInput: { maxLength: 12, style: { fontFamily: "monospace", letterSpacing: 2 } } }} />
              <Button variant="contained" disabled={busy || code.trim().length < 4}
                onClick={async () => { if (await run(() => joinTeam(project.id, code.trim()), "You joined the team!")) setCode(""); }}>
                Join
              </Button>
            </Stack>
          </Paper>
        </Stack>
      ) : (
        !data.locked && (
          <Alert severity="info">
            {data.formation === "random" ? "Teams will be formed at random by your teacher." : "Your teacher will place you in a team."} You'll get a notification.
          </Alert>
        )
      )}

      {others.length > 0 && (
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1, color: "text.secondary" }}>Other teams ({others.length})</Typography>
          <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)", xl: "repeat(3, 1fr)" } }}>
            {others.map((t) => (
              <Paper key={t.id} variant="outlined" sx={{ p: 2 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
                  <Typography sx={{ fontWeight: 600, flexGrow: 1 }} noWrap>{t.name}</Typography>
                  <CapacityChip team={t} max={data.team_max} min={data.team_min} />
                </Stack>
                <Typography variant="body2" sx={{ color: "text.secondary" }}>{t.members.map((m) => m.name).join(", ") || "—"}</Typography>
              </Paper>
            ))}
          </Box>
        </Box>
      )}

      <RenameDialog rename={rename} setRename={setRename} busy={busy}
        onSave={(id, name) => run(() => renameTeam(id, name), "Team renamed.")} />
      <Snackbar open={Boolean(snack)} autoHideDuration={3500} onClose={() => setSnack(null)} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : undefined}
      </Snackbar>
    </Stack>
  );
}

function RenameDialog({ rename, setRename, busy, onSave }) {
  const [name, setName] = useState("");
  useEffect(() => setName(rename?.name ?? ""), [rename]);
  return (
    <Dialog open={Boolean(rename)} onClose={() => setRename(null)} maxWidth="xs" fullWidth>
      <DialogTitle>Rename team</DialogTitle>
      <DialogContent dividers>
        <TextField autoFocus fullWidth label="Team name" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 50 } }} />
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setRename(null)}>Cancel</Button>
        <Button variant="contained" disabled={busy || name.trim().length < 2}
          onClick={async () => { if (await onSave(rename.id, name.trim())) setRename(null); }}>
          {busy ? <CircularProgress size={20} color="inherit" /> : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
