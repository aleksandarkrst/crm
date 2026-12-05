import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { paths } from '../lib/paths';
import { useStore } from '../store/store';
import { NewMeetingDialog } from './NewMeetingDialog';

/**
 * `meetings.openDialog(seed)` from anywhere (the Calendar, the create menu, company, contact and
 * opportunity cards, visit plans, the command palette): the glass New meeting dialog (CD-540) over
 * the page, prefilled with the seed. A seed with an `id` opens that meeting's page instead, where
 * it is edited in place (once per seed: React's StrictMode runs a mount effect twice, CD-287).
 */
export function MeetingDialog() {
  const { s, meetings } = useStore();
  const navigate = useNavigate();
  const seed = s.meetingDialog;
  const handled = useRef<typeof seed>(null);
  useEffect(() => {
    if (!seed?.id || handled.current === seed) return;
    handled.current = seed;
    meetings.closeDialog();
    navigate(paths.meeting(seed.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per seed
  }, [seed]);
  if (!seed || seed.id) return null;
  // A new seed (another "New meeting") starts a fresh dialog.
  return <NewMeetingDialog key={JSON.stringify(seed)} seed={seed} onClose={meetings.closeDialog} />;
}
