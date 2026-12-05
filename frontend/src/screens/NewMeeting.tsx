import { useEffect, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { paths } from '../lib/paths';
import { type MeetingDialogSeed, meetingSeedOf } from '../store/meetings';
import { useStore } from '../store/store';

/**
 * /meetings/new (CD-221's New meeting page, kept for old links): since CD-540 a new meeting is the
 * glass dialog, so this opens it, prefilled from the URL, over the Calendar.
 */
export function NewMeeting() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { meetings } = useStore();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    meetings.openDialog(meetingSeedOf(params, (location.state as { meeting?: MeetingDialogSeed } | null)?.meeting));
    navigate(paths.calendar(), { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);
  return null;
}
