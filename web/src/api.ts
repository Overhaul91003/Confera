export interface User { id: string; email: string; name: string; emailVerified: boolean }
export interface JoinRequests { approval: boolean; waiting: { id: string; name: string }[] }
export interface Waiting { waiting: true; requestKey: string }
export interface MeetingSummary {
  code: string; title: string; createdAt: string; endedAt: string | null; isHost: boolean; activeCount: number;
}
export interface MeetingInfo { code: string; title: string; endedAt: string | null; isHost: boolean }
export interface JoinResult {
  token: string; serverUrl: string; identity: string; key: string; role: 'host' | 'guest'; title: string;
}
export interface ChatMessage { id: string; senderId: string; senderName: string; body: string; sentAt: string }
export interface MeetingHistory {
  code: string; title: string; createdAt: string; endedAt: string | null;
  attendance: { id: string; name: string; role: 'host' | 'guest'; joinedAt: string; leftAt: string | null }[];
  recordings: {
    id: string; status: 'starting' | 'active' | 'stopping' | 'ready' | 'failed';
    createdAt: string; durationMs: number | null; sizeBytes: number | null;
  }[];
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.';

async function request<T>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(key && { Authorization: `Bearer ${key}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Can’t reach Confera. Check your connection and try again.');
  }
  const text = await response.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    throw new ApiError(response.status, 'Confera isn’t responding properly. Try again in a moment.');
  }
  if (!response.ok) {
    throw new ApiError(response.status, (data as { error?: string } | undefined)?.error ?? 'Something went wrong. Try again.');
  }
  return data as T;
}

const at = (code: string) => `/meetings/${encodeURIComponent(code)}`;

export const api = {
  config: () => request<{ recording: boolean; email: boolean }>('GET', '/config'),
  me: () => request<{ user: User | null }>('GET', '/auth/me'),
  signup: (body: { email: string; name: string; password: string }) => request<{ user: User }>('POST', '/auth/signup', body),
  login: (body: { email: string; password: string }) => request<{ user: User }>('POST', '/auth/login', body),
  forgotPassword: (email: string) => request<void>('POST', '/auth/forgot', { email }),
  resetPassword: (token: string, password: string) => request<void>('POST', '/auth/reset', { token, password }),
  verifyEmail: (token: string) => request<void>('POST', '/auth/verify', { token }),
  resendVerification: () => request<void>('POST', '/auth/resend'),
  logout: () => request<void>('POST', '/auth/logout'),
  meetings: () => request<{ meetings: MeetingSummary[] }>('GET', '/meetings'),
  createMeeting: (title: string) => request<{ code: string }>('POST', '/meetings', { title }),
  meeting: (code: string) => request<MeetingInfo>('GET', at(code)),
  history: (code: string) => request<MeetingHistory>('GET', `${at(code)}/history`),
  join: (code: string, name: string, requestKey?: string) =>
    request<JoinResult | Waiting>('POST', `${at(code)}/join`, { name, requestKey }),
  joinRequests: (code: string) => request<JoinRequests>('GET', `${at(code)}/requests`),
  decide: (code: string, id: string, admit: boolean) => request<void>('POST', `${at(code)}/requests/${id}`, { admit }),
  setApproval: (code: string, enabled: boolean) => request<void>('PUT', `${at(code)}/approval`, { enabled }),
  messages: (code: string, key: string) => request<{ messages: ChatMessage[] }>('GET', `${at(code)}/messages`, undefined, key),
  sendMessage: (code: string, key: string, body: string) =>
    request<{ message: ChatMessage }>('POST', `${at(code)}/messages`, { body }, key),
  mute: (code: string, identity: string) => request<void>('POST', `${at(code)}/participants/${identity}/mute`),
  remove: (code: string, identity: string) => request<void>('DELETE', `${at(code)}/participants/${identity}`),
  end: (code: string) => request<void>('POST', `${at(code)}/end`),
  startRecording: (code: string) => request<void>('POST', `${at(code)}/recording`),
  stopRecording: (code: string) => request<void>('DELETE', `${at(code)}/recording`),
  recordingUrl: (code: string, id: string) => `/api${at(code)}/recordings/${id}`,
};
