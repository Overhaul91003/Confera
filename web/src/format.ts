export function formatDuration(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000));
  const [hours, minutes, seconds] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  if (hours) return `${hours} h ${minutes} min`;
  if (minutes) return `${minutes} min ${seconds} s`;
  return `${seconds} s`;
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export const formatDay = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });

export const formatTime = (iso: string) => new Date(iso).toLocaleTimeString([], { timeStyle: 'short' });

export const formatSize = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

/** Accepts a full meeting link or a code, including one heard aloud and typed without dashes. */
export function readCode(input: string) {
  const text = input.trim().toLowerCase();
  const fromLink = /\/m\/([^/?#\s]+)/.exec(text)?.[1];
  if (fromLink) return fromLink;
  const letters = text.replace(/[\s-]+/g, '');
  return /^[a-z0-9]{10}$/.test(letters)
    ? `${letters.slice(0, 3)}-${letters.slice(3, 7)}-${letters.slice(7)}`
    : text.replace(/\s+/g, '-');
}
