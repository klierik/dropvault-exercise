import { useEffect, useRef } from 'react';
import { Button } from '../../ui';
import { usePauseOffer, useResumeOffer } from './useAdmin';

/**
 * The kill switch for one drop. Shows the server's `paused`; disabled while either request runs, so a double
 * click sends one. `title` names the drop in the accessible label (list rows); without it the text says "sales".
 */
export function PauseToggle({ id, paused, title }: { id: string; paused: boolean; title?: string }) {
  const pause = usePauseOffer(id);
  const resume = useResumeOffer(id);
  const busy = pause.isPending || resume.isPending;
  // isPending and the new `paused` reach the button only on a later render; a double click lands before it.
  // The ref is synchronous: it holds from the click until the server's answer is on screen (or the call failed).
  const inFlight = useRef(false);
  useEffect(() => {
    inFlight.current = false;
  }, [paused]);
  const toggle = () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const done = {
      onError: () => (inFlight.current = false),
      // Already in that state (another admin): `paused` will not change, so release here.
      onSuccess: (d: { paused: boolean }) => {
        if (d.paused === paused) inFlight.current = false;
      },
    };
    if (paused) resume.mutate(undefined, done);
    else pause.mutate(undefined, done);
  };
  const verb = paused ? 'Resume' : 'Pause';
  return (
    <Button
      size={title ? 'xs' : 'sm'}
      variant={paused ? 'filled' : 'light'}
      color={paused ? 'vault' : 'orange'}
      aria-label={title ? `${verb} ${title}` : undefined}
      disabled={busy}
      loading={busy}
      onClick={toggle}
    >
      {title ? verb : `${verb} sales`}
    </Button>
  );
}
