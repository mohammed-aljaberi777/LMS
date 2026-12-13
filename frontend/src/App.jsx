/**
 * Root component — composes AuthProvider, layouts, and routes.
 *
 * Nested routing pattern:
 *
 *   <Route element={<Layout />}>     ← parent provides shell
 *     <Route path="/home" ... />     ← child renders inside <Outlet />
 *     <Route path="/courses" ... />
 *     ...
 *   </Route>
 *
 * The Layout (AppBar + Sidebar) renders only once and stays mounted as
 * the user moves between protected pages — no flicker.
 */

import { Route, Routes } from "react-router-dom";

import { AuthProvider } from "./auth/AuthContext";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";

import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import DashboardPage from "./pages/DashboardPage";
import CoursesPage from "./pages/CoursesPage";
import CourseDetailPage from "./pages/CourseDetailPage";
import MyCoursesPage from "./pages/MyCoursesPage";
import TeachingPage from "./pages/TeachingPage";
import AssignmentsPage from "./pages/AssignmentsPage";
import AssignmentDetailPage from "./pages/AssignmentDetailPage";
import NotificationsPage from "./pages/NotificationsPage";
import ProfilePage from "./pages/ProfilePage";
import AdminUsersPage from "./pages/AdminUsersPage";
import AdminCategoriesPage from "./pages/AdminCategoriesPage";
import TakeQuizPage from "./pages/TakeQuizPage";
import QuizResultsPage from "./pages/QuizResultsPage";
import CourseForumPage from "./pages/CourseForumPage";
import ThreadPage from "./pages/ThreadPage";
import AdminGradingScalePage from "./pages/AdminGradingScalePage";
import GradesPage from "./pages/GradesPage";
import GradebookPage from "./pages/GradebookPage";
import MyCourseGradesPage from "./pages/MyCourseGradesPage";
import ProjectPage from "./pages/ProjectPage";
import AdminEmailsPage from "./pages/AdminEmailsPage";
import VerifyEmailPage from "./pages/VerifyEmailPage";
import AdminGradeCorrectionsPage from "./pages/AdminGradeCorrectionsPage";
import AdminCourseGradesPage from "./pages/AdminCourseGradesPage";
import LiveRoomPage from "./pages/LiveRoomPage";
import TrashPage from "./pages/TrashPage";
import AdminAttendancePolicyPage from "./pages/AdminAttendancePolicyPage";
import AttendancePage from "./pages/AttendancePage";
import MyCourseAttendancePage from "./pages/MyCourseAttendancePage";
import CourseRegisterPage from "./pages/CourseRegisterPage";
import CheckinScreenPage from "./pages/CheckinScreenPage";
import CheckinPage from "./pages/CheckinPage";

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        {/* ---------- Public ---------- */}
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />

        {/* ---------- Protected, share the Layout shell ---------- */}
        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route path="/home" element={<DashboardPage />} />
          <Route path="/courses" element={<CoursesPage />} />
          <Route path="/courses/:courseId" element={<CourseDetailPage />} />
          <Route path="/my-courses" element={<MyCoursesPage />} />
          <Route path="/teaching" element={<TeachingPage />} />
          <Route path="/assignments" element={<AssignmentsPage />} />
          <Route path="/assignments/:assignmentId" element={<AssignmentDetailPage />} />
          <Route path="/quizzes/:quizId/take" element={<TakeQuizPage />} />
          <Route path="/quizzes/:quizId/results" element={<QuizResultsPage />} />
          <Route path="/courses/:courseId/forum" element={<CourseForumPage />} />
          <Route path="/forum/threads/:threadId" element={<ThreadPage />} />
          <Route path="/grades" element={<GradesPage />} />
          <Route path="/courses/:courseId/grades" element={<GradebookPage />} />
          <Route path="/my-grades/:courseId" element={<MyCourseGradesPage />} />
          <Route path="/projects/:projectId" element={<ProjectPage />} />
          <Route path="/live/:sessionId" element={<LiveRoomPage />} />
          <Route path="/trash" element={<TrashPage />} />
          <Route path="/admin/attendance-policy" element={<AdminAttendancePolicyPage />} />
          <Route path="/attendance" element={<AttendancePage />} />
          <Route path="/attendance/course/:courseId" element={<CourseRegisterPage />} />
          <Route path="/attendance/:courseId" element={<MyCourseAttendancePage />} />
          <Route path="/checkin-screen/:sessionId" element={<CheckinScreenPage />} />
          <Route path="/checkin/:sessionId" element={<CheckinPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/admin/users" element={<AdminUsersPage />} />
          <Route path="/admin/categories" element={<AdminCategoriesPage />} />
          <Route path="/admin/grading-scale" element={<AdminGradingScalePage />} />
          <Route path="/admin/grade-corrections" element={<AdminGradeCorrectionsPage />} />
          <Route path="/admin/grade-corrections/:courseId" element={<AdminCourseGradesPage />} />
          <Route path="/admin/emails" element={<AdminEmailsPage />} />
        </Route>

        {/* Fallback */}
        <Route path="*" element={<HomePage />} />
      </Routes>
    </AuthProvider>
  );
}
