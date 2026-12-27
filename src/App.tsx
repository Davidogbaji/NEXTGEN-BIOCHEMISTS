import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AdminLayout } from './components/layout/AdminLayout';
import { StudentLayout } from './components/layout/StudentLayout';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { LoadingSpinner } from './components/ui/StateViews';
import { AdminLoginPage, ForgotPasswordPage, LoginPage, RegisterPage } from './pages/AuthPages';

const AdminDashboard = lazy(() =>
  import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })),
);
const StudentsPage = lazy(() =>
  import('./pages/admin/StudentsPage').then((m) => ({ default: m.StudentsPage })),
);
const ClassesPage = lazy(() =>
  import('./pages/admin/ClassesPage').then((m) => ({ default: m.ClassesPage })),
);
const SubjectsPage = lazy(() =>
  import('./pages/admin/SubjectsPage').then((m) => ({ default: m.SubjectsPage })),
);
const ExaminationsPage = lazy(() =>
  import('./pages/admin/ExaminationsPage').then((m) => ({ default: m.ExaminationsPage })),
);
const QuestionBankPage = lazy(() =>
  import('./pages/admin/QuestionBankPage').then((m) => ({ default: m.QuestionBankPage })),
);
const SubmissionsPage = lazy(() =>
  import('./pages/admin/SubmissionsPage').then((m) => ({ default: m.SubmissionsPage })),
);
const GradingPage = lazy(() =>
  import('./pages/admin/GradingPage').then((m) => ({ default: m.GradingPage })),
);
const ResultsPage = lazy(() =>
  import('./pages/admin/ResultsPage').then((m) => ({ default: m.ResultsPage })),
);
const ReportsPage = lazy(() =>
  import('./pages/admin/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/admin/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

const StudentDashboard = lazy(() =>
  import('./pages/student/StudentDashboard').then((m) => ({ default: m.StudentDashboard })),
);
const StudentExamsPage = lazy(() =>
  import('./pages/student/StudentExamsPage').then((m) => ({ default: m.StudentExamsPage })),
);
const PreExamInstructionsPage = lazy(() =>
  import('./pages/student/PreExamInstructionsPage').then((m) => ({
    default: m.PreExamInstructionsPage,
  })),
);
const ExamEnginePage = lazy(() =>
  import('./pages/student/ExamEnginePage').then((m) => ({ default: m.ExamEnginePage })),
);
const StudentAttemptsPage = lazy(() =>
  import('./pages/student/StudentAttemptsPage').then((m) => ({ default: m.StudentAttemptsPage })),
);
const ObjectiveReviewPage = lazy(() =>
  import('./pages/student/ObjectiveReviewPage').then((m) => ({ default: m.ObjectiveReviewPage })),
);
const StudentResultsPage = lazy(() =>
  import('./pages/student/StudentResultsPage').then((m) => ({ default: m.StudentResultsPage })),
);
const LeaderboardPage = lazy(() =>
  import('./pages/LeaderboardPage').then((m) => ({ default: m.LeaderboardPage })),
);

function PageLoader() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center">
      <LoadingSpinner label="Loading page..." />
    </div>
  );
}

function RootRedirect() {
  const { user, role, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoadingSpinner label="Loading NEXTGEN BIOCHEMISTS..." />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (role === 'admin') return <Navigate to="/admin" replace />;
  return <Navigate to="/student" replace />;
}

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<RootRedirect />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/admin/login" element={<AdminLoginPage />} />

              {/* Administrator / Tutor Routes */}
              <Route
                path="/admin"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<AdminDashboard />} />
                <Route path="students" element={<StudentsPage />} />
                <Route path="classes" element={<ClassesPage />} />
                <Route path="subjects" element={<SubjectsPage />} />
                <Route path="examinations" element={<ExaminationsPage />} />
                <Route path="questions" element={<QuestionBankPage />} />
                <Route path="submissions" element={<SubmissionsPage />} />
                <Route path="grading" element={<GradingPage />} />
                <Route path="grading/:attemptId" element={<GradingPage />} />
                <Route path="results" element={<ResultsPage />} />
                <Route path="leaderboard" element={<LeaderboardPage />} />
                <Route path="reports" element={<ReportsPage />} />
                <Route path="settings" element={<SettingsPage />} />
              </Route>

              {/* Student Portal Routes */}
              <Route
                path="/student"
                element={
                  <ProtectedRoute allowedRoles={['student']}>
                    <StudentLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<StudentDashboard />} />
                <Route path="exams" element={<StudentExamsPage />} />
                <Route path="exams/:examId/start" element={<PreExamInstructionsPage />} />
                <Route path="attempts" element={<StudentAttemptsPage />} />
                <Route path="attempts/:attemptId/review" element={<ObjectiveReviewPage />} />
                <Route path="results" element={<StudentResultsPage />} />
                <Route path="leaderboard" element={<LeaderboardPage />} />
              </Route>

              {/* Dedicated Fullscreen-ready Exam Engine Route */}
              <Route
                path="/student/attempt/:attemptId"
                element={
                  <ProtectedRoute allowedRoles={['student', 'admin']}>
                    <ExamEnginePage />
                  </ProtectedRoute>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
