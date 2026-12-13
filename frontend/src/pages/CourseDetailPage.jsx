/**
 * CourseDetailPage — single course view with materials section.
 *
 * Sections:
 *  1. Header (back button)
 *  2. Course info card (title, description, category, enroll/owner status)
 *  3. Materials section
 *     - For owner: Upload Document / Add Video buttons
 *     - For viewers with access: list of materials with download/open
 *     - For non-enrolled: a hint to enrol first
 */

import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Paper,
  Snackbar,
  Stack,
  Typography,
} from "@mui/material";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import UploadFileRoundedIcon from "@mui/icons-material/UploadFileRounded";
import VideoLibraryRoundedIcon from "@mui/icons-material/VideoLibraryRounded";
import CampaignRoundedIcon from "@mui/icons-material/CampaignRounded";
import VideocamRoundedIcon from "@mui/icons-material/VideocamRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import Inventory2RoundedIcon from "@mui/icons-material/Inventory2Rounded";
import UnarchiveRoundedIcon from "@mui/icons-material/UnarchiveRounded";

import { useAuth } from "../auth/AuthContext";
import { buildAssetUrl } from "../api/client";
import { archiveCourse, getCourse } from "../api/courses";
import EditCourseDialog from "../components/EditCourseDialog";
import TimetableDialog from "../components/TimetableDialog";
import { DAY_NAMES, getSchedule } from "../api/term";
import CalendarMonthRoundedIcon from "@mui/icons-material/CalendarMonthRounded";
import {
  enrollInCourse,
  listMyEnrolledCourses,
} from "../api/enrollments";
import {
  addVideoMaterial,
  deleteMaterial,
  downloadMaterial,
  listCourseMaterials,
  uploadDocumentMaterial,
} from "../api/materials";

import UploadDocumentDialog from "../components/UploadDocumentDialog";
import AddVideoDialog from "../components/AddVideoDialog";
import AnnounceDialog from "../components/AnnounceDialog";
import MaterialList from "../components/MaterialList";
import LiveSessionList from "../components/LiveSessionList";
import CreateLiveSessionDialog from "../components/CreateLiveSessionDialog";
import CourseQuizzesSection from "../components/CourseQuizzesSection";
import CourseForumPreview from "../components/CourseForumPreview";
import CourseProjectsSection from "../components/projects/CourseProjectsSection";
import { postAnnouncement } from "../api/notifications";
import {
  createLiveSession,
  deleteLiveSession,
  listCourseLiveSessions,
  regenerateSessionLink,
  reopenLiveSession,
  updateLiveSession,
} from "../api/liveSessions";
import { BackLink, CourseCover, PageSkeleton } from "../components/ui";

export default function CourseDetailPage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [course, setCourse] = useState(null);
  const [isEnrolled, setIsEnrolled] = useState(false);
  const [materials, setMaterials] = useState([]);
  const [accessDenied, setAccessDenied] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [enrolling, setEnrolling] = useState(false);
  const [editSession, setEditSession] = useState(null); // live session being edited
  const [snack, setSnack] = useState(null);

  // Live sessions
  const [liveSessions, setLiveSessions] = useState([]);

  // Dialogs
  const [uploadDocOpen, setUploadDocOpen] = useState(false);
  const [addVideoOpen, setAddVideoOpen] = useState(false);
  const [announceOpen, setAnnounceOpen] = useState(false);
  const [createSessionOpen, setCreateSessionOpen] = useState(false);
  const [editCourseOpen, setEditCourseOpen] = useState(false);
  const [timetableOpen, setTimetableOpen] = useState(false);
  const [schedule, setSchedule] = useState(null);

  const isOwner = course && course.instructor_id === user?.id;
  const isAdmin = user?.role === "admin";
  const canSeeMaterials = isOwner || isAdmin || isEnrolled;

  // Initial load.
  useEffect(() => {
    async function load() {
      try {
        const [c, mine] = await Promise.all([
          getCourse(courseId),
          listMyEnrolledCourses().catch(() => []),
        ]);
        setCourse(c);
        const enrolled = mine.some((m) => m.id === c.id);
        setIsEnrolled(enrolled);

        // Try fetching materials + live sessions if we have access.
        if (
          c.instructor_id === user?.id ||
          user?.role === "admin" ||
          enrolled
        ) {
          try {
            const mats = await listCourseMaterials(c.id);
            setMaterials(mats);
          } catch (err) {
            if (err.response?.status === 403) setAccessDenied(true);
          }
          getSchedule(c.id).then(setSchedule).catch(() => {});
          try {
            const sessions = await listCourseLiveSessions(c.id);
            setLiveSessions(sessions);
          } catch {
            // ignore — live sessions are optional
          }
        }
      } catch (err) {
        setError(err.response?.data?.detail || "Could not load course.");
      } finally {
        setLoading(false);
      }
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  async function refreshMaterials() {
    try {
      const mats = await listCourseMaterials(courseId);
      setMaterials(mats);
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Failed to reload materials.",
      });
    }
  }

  async function handleEnroll() {
    setEnrolling(true);
    try {
      await enrollInCourse(course.id);
      setIsEnrolled(true);
      // Now that we're enrolled, fetch materials.
      try {
        const mats = await listCourseMaterials(course.id);
        setMaterials(mats);
        setAccessDenied(false);
      } catch {
        // ignore
      }
      setSnack({ severity: "success", message: "Enrolled successfully." });
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Enrolment failed.",
      });
    } finally {
      setEnrolling(false);
    }
  }

  async function handleUploadDocument({ title, file }) {
    await uploadDocumentMaterial(course.id, { title, file });
    await refreshMaterials();
    setSnack({ severity: "success", message: "Document uploaded." });
  }

  async function handleAddVideo({ title, video_url }) {
    await addVideoMaterial(course.id, { title, video_url });
    await refreshMaterials();
    setSnack({ severity: "success", message: "Video link added." });
  }

  async function handleSendAnnouncement({ message, sendEmail, subject }) {
    const result = await postAnnouncement(course.id, message, { sendEmail, subject });
    const emailPart = sendEmail
      ? ` · ${result.emailed} email${result.emailed === 1 ? "" : "s"} on the way` +
        (result.email_skipped ? ` (${result.email_skipped} skipped — address not allowed)` : "")
      : "";
    setSnack({
      severity: "success",
      message:
        result.recipients > 0
          ? `Announcement sent to ${result.recipients} student${result.recipients === 1 ? "" : "s"}${emailPart}.`
          : "Announcement saved (no students enrolled yet).",
    });
  }

  async function handleCreateLiveSession(payload) {
    const created = await createLiveSession(course.id, payload);
    setLiveSessions((prev) =>
      [...prev, created].sort(
        (a, b) => new Date(a.start_time) - new Date(b.start_time),
      ),
    );
    setSnack({
      severity: "success",
      message: "Live session scheduled and students notified.",
    });
  }

  async function handleUpdateLiveSession(payload) {
    const timeChanged = new Date(payload.start_time).getTime() !== new Date(editSession.start_time).getTime();
    const updated = await updateLiveSession(editSession.id, payload);
    setLiveSessions((prev) =>
      prev.map((s) => (s.id === updated.id ? updated : s)).sort((a, b) => new Date(a.start_time) - new Date(b.start_time)),
    );
    setSnack({
      severity: "success",
      message: timeChanged ? "Session updated — students were told about the new time." : "Session updated.",
    });
  }

  async function handleRegenerateLink(session) {
    if (!window.confirm(`Create a new link for "${session.title}"? The old link will no longer be shown to students.`)) return;
    try {
      const updated = await regenerateSessionLink(session.id);
      setLiveSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setSnack({ severity: "success", message: "New meeting link created." });
    } catch (err) {
      setSnack({ severity: "error", message: err.response?.data?.detail || "Could not create a new link." });
    }
  }

  async function toggleArchive(archived) {
    const msg = archived
      ? `Archive "${course.title}"? It becomes read-only and leaves the course catalogue. Students keep their access and grades. You can unarchive it any time.`
      : `Unarchive "${course.title}"? Students can submit work and new students can join again.`;
    if (!window.confirm(msg)) return;
    try {
      setCourse(await archiveCourse(course.id, archived));
      setSnack({ severity: "success", message: archived ? "Course archived." : "Course is active again." });
    } catch (err) {
      setSnack({ severity: "error", message: err.response?.data?.detail || "Could not change the course." });
    }
  }

  async function handleReopen(session) {
    if (!window.confirm(`Reopen "${session.title}"? Students can join again until its planned end.`)) return;
    try {
      const updated = await reopenLiveSession(session.id);
      setLiveSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setSnack({ severity: "success", message: "Class reopened." });
    } catch (err) {
      setSnack({ severity: "error", message: err.response?.data?.detail || "Could not reopen the class." });
    }
  }

  async function handleDeleteLiveSession(session) {
    if (!window.confirm(`Delete "${session.title}"? This cannot be undone.`))
      return;
    try {
      await deleteLiveSession(session.id);
      setLiveSessions((prev) => prev.filter((s) => s.id !== session.id));
      setSnack({ severity: "success", message: "Session deleted." });
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Delete failed.",
      });
    }
  }

  async function handleDownload(material) {
    try {
      await downloadMaterial(
        material.id,
        material.original_filename || material.title || "file",
      );
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Download failed.",
      });
    }
  }

  async function handleDeleteMaterial(material) {
    if (!window.confirm(`Delete "${material.title}"? This cannot be undone.`)) {
      return;
    }
    try {
      await deleteMaterial(material.id);
      setMaterials((prev) => prev.filter((m) => m.id !== material.id));
      setSnack({ severity: "success", message: "Material deleted." });
    } catch (err) {
      setSnack({
        severity: "error",
        message: err.response?.data?.detail || "Delete failed.",
      });
    }
  }

  if (loading) {
    return (
      <PageSkeleton variant="detail" />
    );
  }

  if (error) {
    return (
      <Box>
        <BackLink onClick={() => navigate(-1)}>Back</BackLink>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  }

  return (
    <Box>
      <BackLink onClick={() => navigate(-1)}>Back</BackLink>

      {course.archived_at && (
        <Alert severity="info" icon={<Inventory2RoundedIcon />} sx={{ mb: 2 }}
          action={isOwner ? (
            <Button color="inherit" size="small" startIcon={<UnarchiveRoundedIcon />} onClick={() => toggleArchive(false)}>
              Unarchive
            </Button>
          ) : undefined}>
          This course is <strong>archived</strong> — it's read-only. You can still see everything and your grades, but nothing new can be submitted.
        </Alert>
      )}

      {/* ---------- Course info ---------- */}
      <Paper
        sx={{
          overflow: "hidden",
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1.4fr) minmax(0, 1fr)" },
        }}
      >
        <Box sx={{ p: { xs: 3, sm: 4, md: 5 }, order: { xs: 2, md: 1 } }}>
          <Typography variant="overline" sx={{ color: "text.secondary", display: "block", mb: 1 }}>
            {course.category || "Course"}
          </Typography>
          <Typography variant="h3" component="h1" sx={{ fontSize: { xs: "1.75rem", sm: "2.25rem" } }}>
            {course.title}
          </Typography>

          <Typography sx={{ color: "text.secondary", whiteSpace: "pre-wrap", mt: 2, mb: 3.5, maxWidth: 620 }}>
            {course.description}
          </Typography>

          <Stack direction="row" useFlexGap sx={{ alignItems: "center", flexWrap: "wrap", gap: 1.5 }}>
            {isOwner ? (
              <>
                <Button
                  variant="contained"
                  startIcon={<CampaignRoundedIcon />}
                  onClick={() => setAnnounceOpen(true)}
                >
                  Announce
                </Button>
                <Button variant="outlined" startIcon={<EditRoundedIcon />} onClick={() => setEditCourseOpen(true)}>
                  Edit course
                </Button>
                {!course.archived_at && (
                  <Button color="inherit" startIcon={<Inventory2RoundedIcon />} onClick={() => toggleArchive(true)}>
                    Archive
                  </Button>
                )}
                <Chip label="You teach this course" color="primary" />
              </>
            ) : isEnrolled ? (
              <Chip icon={<CheckCircleRoundedIcon />} label="Enrolled" color="success" />
            ) : (
              <Button variant="contained" size="large" onClick={handleEnroll} disabled={enrolling}>
                {enrolling ? <CircularProgress size={22} color="inherit" /> : "Enrol in this course"}
              </Button>
            )}
            <Typography sx={{ color: "text.secondary" }} variant="caption">
              Created {new Date(course.created_at).toLocaleDateString()}
            </Typography>
          </Stack>
        </Box>

        <Box
          sx={{
            order: { xs: 1, md: 2 },
            borderLeft: { md: 1 },
            borderBottom: { xs: 1, md: 0 },
            borderColor: { xs: "divider", md: "divider" },
            minHeight: { xs: 160, md: 260 },
            position: "relative",
          }}
        >
          <CourseCover
            title={course.title}
            src={buildAssetUrl(course.thumbnail_url)}
            height="100%"
            sx={{ position: "absolute", inset: 0 }}
          />
        </Box>
      </Paper>

      {/* ---------- Live Sessions ---------- */}
      <Paper sx={{ p: { xs: 2.5, sm: 4 }, mt: 3 }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={2}
          sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between", mb: 2 }}
        >
          <Stack sx={{ alignItems: "center" }} direction="row" spacing={1}>
            <VideocamRoundedIcon color="error" sx={{ fontSize: 22 }} />
            <Typography variant="h5">Live Sessions</Typography>
          </Stack>
          {isOwner && (
            <Stack direction="row" spacing={1}>
              <Button variant="contained" startIcon={<CalendarMonthRoundedIcon />} onClick={() => setTimetableOpen(true)}>
                Weekly timetable
              </Button>
              <Button
                variant="outlined"
                startIcon={<AddRoundedIcon />}
                onClick={() => setCreateSessionOpen(true)}
              >
                Extra session
              </Button>
            </Stack>
          )}
        </Stack>
        {schedule?.slots?.length > 0 && (
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.5 }}>
            <CalendarMonthRoundedIcon sx={{ fontSize: 16, verticalAlign: "text-bottom", mr: 0.5 }} />
            Every week: {schedule.slots.map((s) => `${DAY_NAMES[s.day]} ${s.start} (${s.mode === "online" ? "online" : s.location})`).join(" · ")}
            {" "}· {schedule.total_classes} classes this term, up to {schedule.allowed_absences} absences allowed
          </Typography>
        )}
        <Divider sx={{ mb: 2 }} />

        {canSeeMaterials && !accessDenied ? (
          <LiveSessionList
            sessions={liveSessions}
            isOwner={isOwner}
            onDelete={handleDeleteLiveSession}
            onRegenerate={handleRegenerateLink}
            onReopen={handleReopen}
            onEdit={setEditSession}
            onCopied={() => setSnack({ severity: "success", message: "Meeting link copied." })}
            emptyMessage={
              isOwner
                ? "You haven't scheduled any sessions yet."
                : "No live sessions scheduled yet."
            }
          />
        ) : (
          <Box sx={{ py: 3, textAlign: "center" }}>
            <Typography sx={{ color: "text.secondary" }}>
              Enrol in this course to see live sessions.
            </Typography>
          </Box>
        )}
      </Paper>

      {/* ---------- Quizzes ---------- */}
      <CourseQuizzesSection
        courseId={course.id}
        isOwner={Boolean(isOwner)}
        canView={Boolean(canSeeMaterials && !accessDenied)}
      />

      {/* ---------- Projects ---------- */}
      <CourseProjectsSection
        courseId={course.id}
        isOwner={Boolean(isOwner)}
        canView={Boolean(canSeeMaterials && !accessDenied)}
      />

      {/* ---------- Discussion ---------- */}
      <CourseForumPreview courseId={course.id} canView={Boolean(canSeeMaterials && !accessDenied)} />

      {/* ---------- Materials ---------- */}
      <Paper sx={{ p: { xs: 2.5, sm: 4 }, mt: 3 }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={2}
          sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between", mb: 2 }}
        >
          <Typography variant="h5">Materials</Typography>
          {isOwner && (
            <Stack direction="row" spacing={1}>
              <Button
                variant="outlined"
                startIcon={<UploadFileRoundedIcon />}
                onClick={() => setUploadDocOpen(true)}
              >
                Upload Document
              </Button>
              <Button
                variant="outlined"
                startIcon={<VideoLibraryRoundedIcon />}
                onClick={() => setAddVideoOpen(true)}
              >
                Add Video
              </Button>
            </Stack>
          )}
        </Stack>
        <Divider sx={{ mb: 1 }} />

        {canSeeMaterials && !accessDenied ? (
          <MaterialList
            materials={materials}
            isOwner={isOwner}
            onDownload={handleDownload}
            onDelete={handleDeleteMaterial}
          />
        ) : (
          <Box sx={{ py: 3, textAlign: "center" }}>
            <Typography sx={{ color: "text.secondary" }}>
              Enrol in this course to view its materials.
            </Typography>
          </Box>
        )}
      </Paper>

      {/* ---------- Dialogs ---------- */}
      <UploadDocumentDialog
        open={uploadDocOpen}
        onClose={() => setUploadDocOpen(false)}
        onUpload={handleUploadDocument}
      />
      <AddVideoDialog
        open={addVideoOpen}
        onClose={() => setAddVideoOpen(false)}
        onAdd={handleAddVideo}
      />
      <AnnounceDialog
        open={announceOpen}
        onClose={() => setAnnounceOpen(false)}
        courseTitle={course.title}
        onSend={handleSendAnnouncement}
      />
      <CreateLiveSessionDialog
        open={Boolean(editSession)}
        session={editSession}
        onClose={() => setEditSession(null)}
        onSave={handleUpdateLiveSession}
      />
      <CreateLiveSessionDialog
        open={createSessionOpen}
        onClose={() => setCreateSessionOpen(false)}
        onCreate={handleCreateLiveSession}
      />

      {/* ---------- Snackbar ---------- */}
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
      <EditCourseDialog open={editCourseOpen} course={course} onClose={() => setEditCourseOpen(false)}
        onSaved={(c) => { setCourse(c); setSnack({ severity: "success", message: "Course updated." }); }} />
      <TimetableDialog open={timetableOpen} courseId={courseId} onClose={() => setTimetableOpen(false)}
        onSaved={async (res) => {
          setSchedule(res);
          setLiveSessions(await listCourseLiveSessions(courseId).catch(() => liveSessions));
          setSnack({ severity: "success", message: res.message || "Timetable saved." });
        }} />
    </Box>
  );
}
