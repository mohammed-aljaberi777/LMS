/**
 * LiveRoomPage — URL: /live/:sessionId
 *
 * The online class INSIDE the LMS (JaaS / Jitsi as a Service).
 *  1) Ask our server for a personal ticket: GET /live-sessions/:id/join
 *     (the server checks enrolment + the 10-minute window and signs a JWT
 *      with the user's real name; the teacher's ticket says "moderator").
 *  2) Load Jitsi's official IFrame API script from 8x8 and embed the meeting.
 *  3) When the user hangs up, go back to the course page.
 *
 * Sessions on other providers (Zoom, Teams, public Jitsi) just get a button
 * that opens their link in a new tab.
 */

import { useEffect, useRef, useState } from "react";
import { Link as RouterLink, useNavigate, useParams } from "react-router-dom";
import { Alert, Box, Button, Chip, CircularProgress, Paper, Stack, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import ShieldRoundedIcon from "@mui/icons-material/ShieldRounded";
import StopCircleRoundedIcon from "@mui/icons-material/StopCircleRounded";

import { endLiveSession, getJoinInfo } from "../api/liveSessions";
import { apiError } from "../api/gradebooks";

const scriptPromises = {};
function loadJitsiScript(src) {
  if (window.JitsiMeetExternalAPI) return Promise.resolve();
  if (!scriptPromises[src]) {
    scriptPromises[src] = new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = src;
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => {
        delete scriptPromises[src];
        reject(new Error("Couldn't load the meeting (check your internet connection)."));
      };
      document.body.appendChild(el);
    });
  }
  return scriptPromises[src];
}

export default function LiveRoomPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const box = useRef(null);
  const apiRef = useRef(null);
  const [ending, setEnding] = useState(false);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let api = null;
    let cancelled = false;
    (async () => {
      try {
        const data = await getJoinInfo(sessionId);
        if (cancelled) return;
        setInfo(data);
        if (data.kind !== "jaas") return;
        await loadJitsiScript(`https://${data.domain}/${data.app_id}/external_api.js`);
        if (cancelled || !box.current) return;
        api = new window.JitsiMeetExternalAPI(data.domain, {
          roomName: data.room,
          jwt: data.jwt,
          parentNode: box.current,
          width: "100%",
          height: "100%",
          configOverwrite: {
            subject: data.title,
            prejoinConfig: { enabled: true },
            disableDeepLinking: true,
            readOnlyName: true, // the name comes from the LMS account (inside the signed JWT) — nobody can rename themselves
          },
        });
        apiRef.current = api;
        const leave = () => navigate(`/courses/${data.course_id}`);
        api.addListener("readyToClose", leave);
      } catch (err) {
        if (!cancelled) setError(err.response ? apiError(err, "You can't join this class right now.") : err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      api?.dispose(); // leave the meeting when the page closes
      apiRef.current = null;
    };
  }, [sessionId, navigate]);

  const back = info ? `/courses/${info.course_id}` : "/home";

  async function endForEveryone() {
    if (!window.confirm("End the class for everyone? All students leave the meeting and can't join again.")) return;
    setEnding(true);
    try {
      await endLiveSession(sessionId);              // 1) lock it on the server: no new tickets
      apiRef.current?.executeCommand("endConference"); // 2) close the meeting for everyone in it
      setTimeout(() => navigate(back), 1500);
    } catch (err) {
      setError(apiError(err, "Couldn't end the class."));
      setEnding(false);
    }
  }

  return (
    <Stack spacing={2} sx={{ height: "calc(100vh - 120px)", minHeight: 480 }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
        <Button component={RouterLink} to={back} startIcon={<ArrowBackRoundedIcon />} size="small">Back to course</Button>
        <Typography variant="h6" sx={{ fontWeight: 700, flexGrow: 1 }} noWrap>{info?.title || "Live class"}</Typography>
        {info?.kind === "jaas" && (
          <Chip size="small" icon={<ShieldRoundedIcon />} color={info.is_moderator ? "primary" : "default"}
            label={info.is_moderator ? "You are the host" : "Signed in as you"} />
        )}
        {info?.kind === "jaas" && info.is_moderator && (
          <Button size="small" variant="contained" color="error" startIcon={<StopCircleRoundedIcon />}
            disabled={ending} onClick={endForEveryone}>
            {ending ? "Ending…" : "End class for everyone"}
          </Button>
        )}
      </Stack>

      {error && <Alert severity="warning">{error}</Alert>}

      {info?.kind === "external" && (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center" }}>
          <Typography sx={{ mb: 2 }}>This class uses an external meeting link.</Typography>
          <Button variant="contained" endIcon={<OpenInNewRoundedIcon />} href={info.url} target="_blank" rel="noopener noreferrer">
            Open the meeting
          </Button>
        </Paper>
      )}

      {(loading || info?.kind === "jaas") && !error && (
        <Box sx={{ position: "relative", flexGrow: 1, borderRadius: 2, overflow: "hidden", bgcolor: "#111", border: 1, borderColor: "divider" }}>
          {loading && (
            <Stack sx={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", color: "grey.300" }} spacing={1.5}>
              <CircularProgress color="inherit" />
              <Typography variant="body2">Opening your classroom…</Typography>
            </Stack>
          )}
          <Box ref={box} sx={{ width: "100%", height: "100%" }} />
        </Box>
      )}
    </Stack>
  );
}
