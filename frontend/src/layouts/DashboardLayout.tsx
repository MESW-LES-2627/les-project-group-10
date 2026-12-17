import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { Avatar } from '@/components/ui';
import { BookingNotifications } from '@/components/dashboard/BookingNotifications';
import { DashboardSidebar } from '@/components/dashboard/DashboardSidebar';
import { useAuth } from '@/auth/useAuth';
import { getInitials } from '@/lib/mentorProfile';

export interface DashboardLayoutProps {
  title: string;
  children: ReactNode;
}

/**
 * Signed-in student shell: full-height sidebar and a slim top bar.
 * Page content sits in the main column, without the public site header.
 */
export function DashboardLayout({ title, children }: DashboardLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user } = useAuth();
  // Students see their student profile; a mentor goes to the mentor editor. An admin has no
  // profile page (an admin is never a student or a mentor), so the avatar leads to the user list.
  const profilePath = user?.isAdmin
    ? '/dashboard/admin/users'
    : user?.isStudent
      ? '/dashboard/student'
      : '/dashboard/profile';

  return (
    <div className="flex min-h-screen w-full bg-canvas">
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close menu"
          className="fixed inset-0 z-20 bg-ink/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <DashboardSidebar open={sidebarOpen} onNavigate={() => setSidebarOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-18 items-center justify-between border-b border-line bg-canvas px-4 lg:px-8">
          <button
            type="button"
            className="flex size-10 items-center justify-center rounded-[10px] text-ink lg:hidden"
            aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
            onClick={() => setSidebarOpen((current) => !current)}
          >
            {sidebarOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <p className="hidden font-sans text-sm font-medium text-ink-muted lg:block">{title}</p>
          <div className="ml-auto flex items-center gap-3">
            {user && (user.isMentor || user.isStudent) && (
              <BookingNotifications
                key={user.id}
                userId={user.id}
                isMentor={user.isMentor}
                isStudent={user.isStudent}
              />
            )}
            <Link
              to={profilePath}
              aria-label="Your profile"
              className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Avatar initials={user ? getInitials(user.username) : ''} tone="tertiary" size="sm" />
            </Link>
          </div>
        </header>
        <div className="flex-1">{children}</div>
      </div>
    </div>
  );
}
