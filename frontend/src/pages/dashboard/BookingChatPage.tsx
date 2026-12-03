import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '@/auth/useAuth';
import { BookingChat } from '@/components/chat/BookingChat';
import { DashboardLayout } from '@/layouts/DashboardLayout';

/** The chat of a paid booking, for its student or its mentor. */
export default function BookingChatPage() {
  const { bookingId } = useParams();
  const { user } = useAuth();

  return (
    <DashboardLayout title="Session chat">
      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 lg:px-8">
        <Link to="/dashboard" className="flex w-fit items-center gap-2 text-sm text-secondary">
          <ArrowLeft aria-hidden="true" className="size-4" />
          Back to dashboard
        </Link>
        <h1 className="font-display text-3xl font-bold text-ink">Session chat</h1>
        {bookingId && user ? (
          // key resets the chat state when moving from one booking to another
          <BookingChat
            key={`${user.id}:${bookingId}`}
            bookingId={bookingId}
            currentUserId={user.id}
          />
        ) : (
          <p role="alert" className="font-sans text-sm text-danger">
            Chat not found.
          </p>
        )}
      </main>
    </DashboardLayout>
  );
}
