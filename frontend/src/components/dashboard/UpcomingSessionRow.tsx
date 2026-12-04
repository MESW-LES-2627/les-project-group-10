import { Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Avatar, buttonVariants } from '@/components/ui';
import type { AvatarTone } from '@/components/ui';

export interface UpcomingSessionRowProps {
  bookingId: string;
  initials: string;
  avatarTone: AvatarTone;
  mentorName: string;
  service: string;
  time: string;
}

export function UpcomingSessionRow({
  bookingId,
  initials,
  avatarTone,
  mentorName,
  service,
  time,
}: UpcomingSessionRowProps) {
  return (
    <div className="flex w-full items-center gap-4 rounded-2xl bg-canvas p-4">
      <Avatar initials={initials} tone={avatarTone} size="md" />
      <div className="flex flex-1 flex-col gap-1">
        <p className="font-sans text-base font-semibold text-ink">{mentorName}</p>
        <p className="font-sans text-sm text-ink-muted">{service}</p>
        <div className="flex items-center gap-1.5">
          <Clock className="size-3.5 text-primary" />
          <p className="font-sans text-xs font-medium text-primary">{time}</p>
        </div>
      </div>
      <Link
        to={`/dashboard/bookings/${bookingId}`}
        className={buttonVariants({ variant: 'outlined', size: 'md' })}
      >
        Details
      </Link>
    </div>
  );
}
