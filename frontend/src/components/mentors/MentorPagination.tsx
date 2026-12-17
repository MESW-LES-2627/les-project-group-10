import { Button } from '@/components/ui';

export interface MentorPaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

/** Previous / next controls for the mentor results. Renders nothing when there is one page. */
export function MentorPagination({ page, totalPages, onPageChange }: MentorPaginationProps) {
  if (totalPages <= 1 && page <= 1) return null;

  return (
    <nav aria-label="Mentor results pages" className="flex items-center justify-between gap-4">
      <Button
        type="button"
        variant="outlined"
        size="md"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        Previous
      </Button>
      <p className="font-sans text-sm text-ink-soft">
        Page {page} of {Math.max(totalPages, 1)}
      </p>
      <Button
        type="button"
        variant="outlined"
        size="md"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        Next
      </Button>
    </nav>
  );
}
