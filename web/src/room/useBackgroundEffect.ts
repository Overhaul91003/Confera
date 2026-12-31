import { useEffect, useRef, useState } from 'react';
import { useLocalParticipant } from '@livekit/components-react';
import { LocalVideoTrack } from 'livekit-client';

export type Effect = 'none' | 'light' | 'blur' | 'office';
type Processor = ReturnType<(typeof import('@livekit/track-processors'))['BackgroundProcessor']>;

const MODES = {
  none: { mode: 'disabled' },
  light: { mode: 'background-blur', blurRadius: 6 },
  blur: { mode: 'background-blur', blurRadius: 18 },
  office: { mode: 'virtual-background', imagePath: '/office-background.jpg' },
} as const;

const supported = 'OffscreenCanvas' in window && 'WebGL2RenderingContext' in window;

export function useBackgroundEffect(onError: (message: string) => void) {
  // Always our own camera; never another participant's track.
  const { cameraTrack, isCameraEnabled } = useLocalParticipant();
  const track = cameraTrack?.track instanceof LocalVideoTrack ? cameraTrack.track : undefined;
  const processor = useRef<Processor | null>(null);
  const [effect, setEffect] = useState<Effect>('none');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // A new camera track starts without an effect.
    processor.current = null;
    setEffect('none');
  }, [track]);

  async function choose(next: Effect) {
    if (!track || busy) return;
    setBusy(true);
    const previous = effect;
    setEffect(next);
    try {
      if (processor.current) {
        await processor.current.switchTo(MODES[next]);
      } else {
        const { BackgroundProcessor } = await import('@livekit/track-processors');
        const created = BackgroundProcessor(MODES[next]);
        await track.setProcessor(created);
        processor.current = created;
      }
    } catch (error) {
      console.error(error);
      setEffect(previous);
      onError('The background couldn’t be changed. Your camera is still on.');
    } finally {
      setBusy(false);
    }
  }

  return { effect, choose, busy, supported, cameraOn: isCameraEnabled };
}
