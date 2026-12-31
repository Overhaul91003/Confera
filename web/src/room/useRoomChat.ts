import { useCallback, useEffect, useState } from 'react';
import { useConnectionState, useDataChannel } from '@livekit/components-react';
import { ConnectionState } from 'livekit-client';
import { api, type ChatMessage } from '../api';
import { mergeMessages } from './chat';

export function useRoomChat(code: string, key: string) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const connection = useConnectionState();

  // Also runs after a reconnect, which picks up anything missed while offline.
  useEffect(() => {
    if (connection !== ConnectionState.Connected) return;
    let current = true;
    api.messages(code, key).then(
      (result) => {
        if (!current) return;
        setMessages((existing) => mergeMessages(existing, result.messages));
        setLoadFailed(false);
      },
      () => current && setLoadFailed(true),
    );
    return () => {
      current = false;
    };
  }, [code, key, connection]);

  const onData = useCallback((data: { payload: Uint8Array; from?: unknown }) => {
    // Chat is only ever sent by our server, never directly by another participant.
    if (data.from) return;
    const message = JSON.parse(new TextDecoder().decode(data.payload)) as ChatMessage;
    setMessages((existing) => mergeMessages(existing, [message]));
  }, []);
  useDataChannel('chat', onData);

  const send = useCallback(async (body: string) => {
    const { message } = await api.sendMessage(code, key, body);
    setMessages((existing) => mergeMessages(existing, [message]));
  }, [code, key]);

  return { messages, send, loadFailed };
}
