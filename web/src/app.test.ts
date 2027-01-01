import { describe, expect, it } from 'vitest';
import type { ChatMessage } from './api';
import { formatDuration, readCode } from './format';
import { mergeMessages } from './room/chat';

const message = (id: string, second: number): ChatMessage => ({
  id, senderId: 'p', senderName: 'Ben', body: id, sentAt: `2026-01-01T00:00:0${second}.000Z`,
});

describe('mergeMessages', () => {
  it('shows a message once when it arrives live and from history, in order', () => {
    const live = mergeMessages([], [message('b', 2)]);
    const merged = mergeMessages(live, [message('a', 1), message('b', 2)]);
    expect(merged.map((m) => m.id)).toEqual(['a', 'b']);
  });
  it('keeps the same array when nothing is new', () => {
    const current = [message('a', 1)];
    expect(mergeMessages(current, [message('a', 1)])).toBe(current);
  });
});

describe('formatting', () => {
  it('formats durations', () => {
    expect([999, 65_000, 3_720_000, -5].map(formatDuration)).toEqual(['1 s', '1 min 5 s', '1 h 2 min', '0 s']);
  });
  it('reads a code from a code or a link', () => {
    expect(readCode(' KDM-4tqz-9xw ')).toBe('kdm-4tqz-9xw');
    expect(['kdm4tqz9xw', 'KDM 4TQZ 9XW', 'kdm - 4tqz - 9xw'].map(readCode)).toEqual(Array(3).fill('kdm-4tqz-9xw'));
    expect(readCode('kdm-4t')).toBe('kdm-4t');
    expect(readCode('https://confera.example/m/kdm-4tqz-9xw?x=1')).toBe('kdm-4tqz-9xw');
  });
});
