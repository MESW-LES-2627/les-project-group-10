import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '@/api/chat';
import { mergeMessages } from '@/lib/chatMessages';

function message(id: string, createdAt: string, body = id): ChatMessage {
  return {
    id,
    bookingId: 'booking-1',
    senderId: 'user-1',
    clientMessageId: `client-${id}`,
    body,
    createdAt,
  };
}

describe('mergeMessages', () => {
  it('keeps the list oldest first', () => {
    const merged = mergeMessages(
      [message('b', '2030-01-01T10:00:02Z')],
      [message('c', '2030-01-01T10:00:03Z'), message('a', '2030-01-01T10:00:01Z')],
    );
    expect(merged.map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });

  it('drops a message that arrives twice, such as a Pusher event after a reload', () => {
    const first = message('a', '2030-01-01T10:00:01Z');
    const merged = mergeMessages([first], [first, { ...first }]);
    expect(merged).toHaveLength(1);
  });

  it('breaks ties between equal timestamps by id', () => {
    const merged = mergeMessages(
      [message('b', '2030-01-01T10:00:00Z')],
      [message('a', '2030-01-01T10:00:00Z')],
    );
    expect(merged.map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('does not change the list it was given', () => {
    const current = [message('a', '2030-01-01T10:00:01Z')];
    mergeMessages(current, [message('b', '2030-01-01T10:00:02Z')]);
    expect(current).toHaveLength(1);
  });
});
