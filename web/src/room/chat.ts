import type { ChatMessage } from '../api';

/** Messages arrive from the saved history, live delivery and our own send. The id decides what is new. */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const known = new Set(current.map((message) => message.id));
  const added = incoming.filter((message) => !known.has(message.id));
  if (added.length === 0) return current;
  return [...current, ...added].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}
