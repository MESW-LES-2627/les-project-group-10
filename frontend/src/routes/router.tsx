import { createBrowserRouter } from 'react-router-dom';
import EditMentorProfilePage from '@/pages/mentors/EditMentorProfilePage';
import MentorServicesPage from '@/pages/dashboard/MentorServicesPage';
import MentorPayoutsPage from '@/pages/dashboard/MentorPayoutsPage';
import MentorPostsPage from '@/pages/dashboard/MentorPostsPage';
import MentorPostPage from '@/pages/mentors/MentorPostPage';
import LandingPage from '@/pages/landing/LandingPage';
import LoginPage from '@/pages/auth/LoginPage';
import SignUpPage from '@/pages/auth/SignUpPage';
import ForgotPasswordPage from '@/pages/auth/ForgotPasswordPage';
import ResetPasswordPage from '@/pages/auth/ResetPasswordPage';
import { MentorOnboardingProvider } from '@/pages/mentor-onboarding/MentorOnboardingProvider';
import MentorProfileStep from '@/pages/mentor-onboarding/MentorProfileStep';
import MentorExpertiseStep from '@/pages/mentor-onboarding/MentorExpertiseStep';
import MentorAvailabilityStep from '@/pages/mentor-onboarding/MentorAvailabilityStep';
import MentorPendingVerificationPage from '@/pages/mentor-onboarding/MentorPendingVerificationPage';
import { StudentOnboardingProvider } from '@/pages/student-onboarding/StudentOnboardingProvider';
import StudentInterestsStep from '@/pages/student-onboarding/StudentInterestsStep';
import StudentPreferencesStep from '@/pages/student-onboarding/StudentPreferencesStep';
import StudentAllSetPage from '@/pages/student-onboarding/StudentAllSetPage';
import StudentDashboardPage from '@/pages/dashboard/StudentDashboardPage';
import StudentBookingDetailsPage from '@/pages/dashboard/StudentBookingDetailsPage';
import BookingChatPage from '@/pages/dashboard/BookingChatPage';
import MessagesPage from '@/pages/dashboard/MessagesPage';
import FindMentorsPage from '@/pages/mentors/FindMentorsPage';
import MentorProfilePage from '@/pages/mentors/MentorProfilePage';
import CheckoutPage from '@/pages/mentors/CheckoutPage';
import BookingConfirmedPage from '@/pages/mentors/BookingConfirmedPage';
import StudentProfilePage from '@/pages/dashboard/StudentProfilePage';
import EditStudentProfilePage from '@/pages/dashboard/EditStudentProfilePage';
import DashboardFindMentorsPage from '@/pages/dashboard/DashboardFindMentorsPage';
import AdminPayoutsPage from '@/pages/admin/AdminPayoutsPage';
import AdminUsersPage from '@/pages/admin/AdminUsersPage';
import AdminSettingsPage from '@/pages/admin/AdminSettingsPage';
import MentorSlotsPage from '@/pages/dashboard/MentorSlotsPage';
import MentorSessionsPage from '@/pages/dashboard/MentorSessionsPage';
import MentorSessionDetailsPage from '@/pages/dashboard/MentorSessionDetailsPage';
import { RequireAuth } from '@/layouts/RequireAuth';

/**
 * App-wide route table.
 */
export const router = createBrowserRouter([
  { path: '/', element: <LandingPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/signup', element: <SignUpPage /> },
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },
  {
    path: '/dashboard',
    element: (
      <RequireAuth>
        <StudentDashboardPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/bookings/:bookingId',
    element: (
      <RequireAuth>
        <StudentBookingDetailsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/bookings/:bookingId/chat',
    element: (
      <RequireAuth>
        <BookingChatPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/messages',
    element: (
      <RequireAuth>
        <MessagesPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/messages/:bookingId',
    element: (
      <RequireAuth>
        <MessagesPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/mentor-sessions',
    element: (
      <RequireAuth>
        <MentorSessionsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/mentor-sessions/:bookingId',
    element: (
      <RequireAuth>
        <MentorSessionDetailsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/mentors',
    element: (
      <RequireAuth>
        <DashboardFindMentorsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/student',
    element: (
      <RequireAuth>
        <StudentProfilePage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/student/edit',
    element: (
      <RequireAuth>
        <EditStudentProfilePage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/profile',
    element: (
      <RequireAuth>
        <EditMentorProfilePage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/slots',
    element: (
      <RequireAuth>
        <MentorSlotsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/services',
    element: (
      <RequireAuth>
        <MentorServicesPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/posts',
    element: (
      <RequireAuth>
        <MentorPostsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/payouts',
    element: (
      <RequireAuth>
        <MentorPayoutsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/admin/users',
    element: (
      <RequireAuth>
        <AdminUsersPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/admin/payouts',
    element: (
      <RequireAuth>
        <AdminPayoutsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/dashboard/admin/settings',
    element: (
      <RequireAuth>
        <AdminSettingsPage />
      </RequireAuth>
    ),
  },
  { path: '/mentors', element: <FindMentorsPage /> },
  {
    path: '/mentors/:mentorId',
    element: <MentorProfilePage />,
  },
  {
    path: '/mentors/:mentorId/posts/:postId',
    element: <MentorPostPage />,
  },
  {
    path: '/mentors/:mentorId/checkout',
    element: (
      <RequireAuth>
        <CheckoutPage />
      </RequireAuth>
    ),
  },
  {
    path: '/mentors/:mentorId/booked',
    element: (
      <RequireAuth>
        <BookingConfirmedPage />
      </RequireAuth>
    ),
  },
  {
    path: '/mentor-onboarding',
    element: <MentorOnboardingProvider />,
    children: [
      { path: 'profile', element: <MentorProfileStep /> },
      { path: 'expertise', element: <MentorExpertiseStep /> },
      { path: 'availability', element: <MentorAvailabilityStep /> },
      { path: 'pending', element: <MentorPendingVerificationPage /> },
    ],
  },
  {
    path: '/student-onboarding',
    element: (
      <RequireAuth>
        <StudentOnboardingProvider />
      </RequireAuth>
    ),
    children: [
      { path: 'interests', element: <StudentInterestsStep /> },
      { path: 'preferences', element: <StudentPreferencesStep /> },
      { path: 'all-set', element: <StudentAllSetPage /> },
    ],
  },
]);
