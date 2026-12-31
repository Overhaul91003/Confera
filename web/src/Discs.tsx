import { useId, type CSSProperties } from 'react';

interface Props {
  /** 0 is apart, 1 is together. */
  closeness: number;
  /** Drifts gently while someone waits. */
  waiting?: boolean;
  labels?: [string, string];
}

/** Two people and the moment they meet. */
export function Discs({ closeness, waiting = false, labels }: Props) {
  const clip = useId();
  const distance = 172 - 92 * Math.min(1, Math.max(0, closeness));
  return (
    <svg className={waiting ? 'discs drifting' : 'discs'} viewBox="0 0 640 320" aria-hidden style={{ '--d': `${distance}px` } as CSSProperties}>
      <defs><clipPath id={clip}><circle className="disc-a" cy="160" r="148" /></clipPath></defs>
      <circle className="disc-a" cy="160" r="148" fill="var(--lipstick)" />
      <circle className="disc-b" cy="160" r="148" fill="var(--tangerine)" />
      <circle className="disc-b" cy="160" r="148" fill="var(--meet)" clipPath={`url(#${clip})`} />
      {labels && (
        <>
          <text className="disc-label-a" y="174" fill="var(--blush)">{labels[0]}</text>
          <text className="disc-label-b" y="174" fill="var(--oxblood)">{labels[1]}</text>
        </>
      )}
    </svg>
  );
}
