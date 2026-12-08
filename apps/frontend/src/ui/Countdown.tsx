import { Text } from '@mantine/core';
import { useEffect, useRef } from 'react';
import { useServerNow } from '../api/server-clock';

/** Time left until `to` on the SERVER clock: mm:ss, hh:mm:ss from one hour, clamped at 00:00. */
export function Countdown({ to, onDone }: { to: string; onDone?: () => void }) {
  const now = useServerNow();
  const left = Math.max(0, Date.parse(to) - now);
  const done = left === 0;

  const fired = useRef<string | null>(null);
  useEffect(() => {
    if (done && fired.current !== to) {
      fired.current = to;
      onDone?.();
    }
  }, [done, to, onDone]);

  return (
    <Text component="span" role="timer" ff="monospace" fw={600} aria-live="off">
      {format(left)}
    </Text>
  );
}

function format(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
