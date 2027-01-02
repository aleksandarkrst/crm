import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError, type LinkDone, passwordApi, type SignupOptions, type SignupProblem, signupApi } from '../lib/api';
import { adoptSession, authMode, devLogin, googleSignIn, passwordSignIn, SignInError, takeSignInProblem } from '../lib/auth';
import { Logo } from './Logo';
import '../styles/auth.css';

/** The 48 px round icon above a state page's title (CD-595): an envelope, or a clock for a link problem. */
type Badge = 'mail' | 'clock';

const BADGE_ICON: Record<Badge, ReactNode> = {
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M4 7l8 6 8-6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
};

/**
 * The card every screen before the app uses: sign-in, creating an account, workspaces, invites
 * (CD-595): the Home blobs, the logo above a glass card, Privacy policy under it.
 */
export function Centered({ title, sub, badge, children }: { title: string; sub?: ReactNode; badge?: Badge; children?: ReactNode }) {
  return (
    <div className="au gs-tokens">
      <div className="au-blobs" aria-hidden="true">
        <span className="au-blob au-blob-1" />
        <span className="au-blob au-blob-2" />
        <span className="au-blob au-blob-3" />
      </div>
      <Logo height={30} />
      <main className="au-card gs-glass">
        {badge && (
          <div className={`au-badge ${badge}`} aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {BADGE_ICON[badge]}
            </svg>
          </div>
        )}
        <div>
          <h1 className="au-h">{title}</h1>
          {sub && <p className="au-sub">{sub}</p>}
        </div>
        {children}
      </main>
      <div className="au-foot">
        <a href="/privacy.html">Privacy policy</a>
      </div>
    </div>
  );
}

export const Problem = ({ children }: { children: ReactNode }) =>
  children ? (
    <div role="alert" className="au-prob">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5.5M12 16.5v.01" />
      </svg>
      <span>{children}</span>
    </div>
  ) : null;

/** A password input with the show/hide eye inside it (CD-595). */
function PasswordInput({
  value,
  onChange,
  autoComplete,
  bad,
  testId,
  ...rest
}: {
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  bad?: boolean;
  testId: string;
  id?: string;
  placeholder?: string;
  autoFocus?: boolean;
  'aria-label'?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <span className="au-pw">
      <input
        {...rest}
        className={bad ? 'form-input bad' : 'form-input'}
        aria-invalid={bad || undefined}
        type={shown ? 'text' : 'password'}
        required
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
      />
      <button type="button" className="au-eye" aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} onClick={() => setShown(!shown)} data-testid="password-toggle">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {shown && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </span>
  );
}

/** "New to Pultly? Create account" and back: the way between the pages before the app. */
function SwitchTo({ question, label, to }: { question: string; label: string; to: string }) {
  const navigate = useNavigate();
  return (
    <div className="au-sw">
      {question}{' '}
      <button type="button" className="au-lk" onClick={() => navigate(to)}>
        {label}
      </button>
    </div>
  );
}

function Or() {
  return (
    <div className="au-or" aria-hidden="true">
      <span />
      or
      <span />
    </div>
  );
}

function GoogleButton({ testId }: { testId?: string }) {
  return (
    <button type="button" className="btn btn-secondary" onClick={googleSignIn} data-testid={testId}>
      <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
        <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z" />
        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
      </svg>
      Continue with Google
    </button>
  );
}

/** What this server offers for creating an account. Until it answers (or if it can't), email only. */
export function useSignupOptions(): SignupOptions {
  const [options, setOptions] = useState<SignupOptions>({ email: true, google: null });
  useEffect(() => {
    signupApi
      .options()
      .then(setOptions)
      .catch(() => {});
  }, []);
  return options;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
const tooMany = (err: unknown) => (err instanceof ApiError && err.status === 429 ? 'Too many attempts. Wait a minute, then try again.' : errorText(err));

/** Where the sign-in page was sent from: the email to fill in, and a note (e.g. after choosing a password). */
type SignInState = { email?: string; notice?: string } | null;

/** The first screen when signed out (/login and anything else): sign in, or go create an account. */
export function SignIn({ onDone, invited }: { onDone: () => void; invited: boolean }) {
  const options = useSignupOptions();
  const navigate = useNavigate();
  const location = useLocation();
  const [problem] = useState(takeSignInProblem);
  const [notice] = useState(() => (location.state as SignInState)?.notice ?? '');
  const [email, setEmail] = useState(() => (location.state as SignInState)?.email ?? '');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  // "Wrong email or password." is about the password field: it gets the red ring until it is edited.
  const [badPassword, setBadPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const toSignup = <SwitchTo question="New to Pultly?" label="Create account" to="/signup" />;

  const run = async (e: FormEvent, signIn: () => Promise<void>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setBadPassword(false);
    try {
      await signIn();
      onDone();
    } catch (err) {
      setError(errorText(err));
      setBadPassword(err instanceof SignInError && err.code === 'credentials');
      setBusy(false);
    }
  };

  if (authMode === 'oidc')
    return (
      <Centered title="Sign in to Pultly" sub={invited ? 'Sign in to accept your invitation.' : 'Welcome back. Sign in with your email and password, or with Google.'}>
        {notice && <p className="au-note">{notice}</p>}
        <Problem>{problem}</Problem>
        {options.google && (
          <>
            <GoogleButton testId="signin-google" />
            <Or />
          </>
        )}
        <form className="au-form" onSubmit={(e) => void run(e, () => passwordSignIn(email.trim().toLowerCase(), password))}>
          <label className="form-label">
            Email
            <input
              className="form-input"
              type="email"
              required
              autoFocus={!email}
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              data-testid="signin-email"
            />
          </label>
          <div className="form-label">
            <div className="au-label-row">
              <label htmlFor="signin-password">Password</label>
              {/* Only when this server can send the reset email (Sentry CRM-BACKEND-3: a 503 otherwise). */}
              {options.email && (
                <button type="button" className="au-lk small" onClick={() => navigate('/forgot-password', { state: { email: email.trim() } })}>
                  Forgot password?
                </button>
              )}
            </div>
            <PasswordInput
              id="signin-password"
              autoFocus={!!email}
              autoComplete="current-password"
              value={password}
              onChange={(value) => {
                setPassword(value);
                setBadPassword(false);
              }}
              bad={badPassword}
              testId="signin-password"
            />
          </div>
          <Problem>{error}</Problem>
          <button type="submit" className="btn btn-primary" disabled={busy} data-testid="signin-submit">
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        {toSignup}
      </Centered>
    );

  return (
    <Centered title="Sign in to Pultly" sub={invited ? 'Sign in with the email address the invitation was sent to.' : 'Development sign-in: no password. Any email creates a user.'}>
      <Problem>{problem}</Problem>
      <form className="au-form" onSubmit={(e) => void run(e, () => devLogin(email.trim(), name.trim() || email.trim()))}>
        <label className="form-label">
          Email
          <input className="form-input" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" data-testid="signin-email" />
        </label>
        <label className="form-label">
          Name
          <input className="form-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
        </label>
        <Problem>{error}</Problem>
        <button type="submit" className="btn btn-primary" disabled={busy} data-testid="signin-submit">
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      {toSignup}
    </Centered>
  );
}

const RESEND_SECONDS = 60;

/** The question and link at the bottom of a page before the app, e.g. "Remembered it? Back to sign in". */
type Switch = { question: string; label: string };

/**
 * Asks for an email link (creating an account, or a new password), then "Check your email" with
 * resend. The answer is the same whether or not the address has an account; the email says more.
 */
function EmailLinkRequest({
  title,
  sub,
  button,
  sent,
  send: request,
  before,
  back,
  testId,
}: {
  title: string;
  sub: string;
  button: string;
  /** The line under "Check your email" (the address in semibold) and the hint under it. */
  sent: (to: string) => { sub: ReactNode; hint: string };
  send: (email: string) => Promise<unknown>;
  before?: ReactNode;
  /** The way back to signing in, on both steps. */
  back: Switch;
  /** Prefix of the test ids: `<testId>-email`, `-submit`, `-resend`, `-other-email`. */
  testId?: string;
}) {
  const location = useLocation();
  const [email, setEmail] = useState(() => (location.state as SignInState)?.email ?? '');
  const [sentTo, setSentTo] = useState('');
  const [wait, setWait] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = (part: string) => (testId ? `${testId}-${part}` : undefined);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const send = async (address: string) => {
    setBusy(true);
    setError('');
    try {
      await request(address);
      setSentTo(address);
      setWait(RESEND_SECONDS);
    } catch (err) {
      setError(tooMany(err));
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) {
    const text = sent(sentTo);
    return (
      <Centered title="Check your email" sub={text.sub} badge="mail">
        <p className="au-note">{text.hint}</p>
        <Problem>{error}</Problem>
        <button type="button" className="btn btn-secondary" disabled={busy || wait > 0} onClick={() => void send(sentTo)} data-testid={id('resend')}>
          {busy ? 'Sending…' : wait > 0 ? `Resend email in ${wait} s` : 'Resend email'}
        </button>
        <button
          type="button"
          className="au-lk center"
          onClick={() => {
            setSentTo('');
            setError('');
          }}
          data-testid={id('other-email')}
        >
          Use a different email
        </button>
        <SwitchTo question={back.question} label={back.label} to="/login" />
      </Centered>
    );
  }

  return (
    <Centered title={title} sub={sub}>
      {before}
      <form
        className="au-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send(email.trim().toLowerCase());
        }}
      >
        <label className="form-label">
          Email
          <input
            className="form-input"
            type="email"
            required
            autoFocus
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            data-testid={id('email')}
          />
        </label>
        <Problem>{error}</Problem>
        <button type="submit" className="btn btn-primary" disabled={busy} data-testid={id('submit')}>
          {busy ? 'Sending…' : button}
        </button>
      </form>
      <SwitchTo question={back.question} label={back.label} to="/login" />
    </Centered>
  );
}

/** Create account's way back to signing in (CD-596: also on "Check your email", where it read "Remembered how to sign in?"). */
const HAVE_ACCOUNT: Switch = { question: 'Already have an account?', label: 'Sign in' };

/**
 * /signup: create an account with Google, or with email: the address first, then a confirmation
 * email whose link leads to choosing a password (VerifySignup).
 */
export function SignUp() {
  const options = useSignupOptions();
  const google = options.google && (
    <>
      <GoogleButton testId="signup-google" />
      <Or />
    </>
  );
  if (!options.email)
    return (
      <Centered title="Create your Pultly account" sub="Choose how you'll sign in. You can create or join a workspace next.">
        {options.google && <GoogleButton testId="signup-google" />}
        <Problem>Creating an account with email isn't available yet{options.google ? '. Continue with Google instead.' : '.'}</Problem>
        <SwitchTo question={HAVE_ACCOUNT.question} label={HAVE_ACCOUNT.label} to="/login" />
      </Centered>
    );
  return (
    <EmailLinkRequest
      title="Create your Pultly account"
      sub="Choose how you'll sign in. You can create or join a workspace next."
      button="Continue with email"
      before={google}
      send={(email) => signupApi.start(email)}
      sent={(to) => ({
        sub: (
          <>
            We sent a link to <b>{to}</b>. Open it to choose your password and finish creating your account. The link works for 24 hours.
          </>
        ),
        hint: 'Nothing there? Check your spam folder, or send it again. If this address already has an account, the email tells you how to sign in instead.',
      })}
      back={HAVE_ACCOUNT}
      testId="signup"
    />
  );
}

/** /forgot-password: a link to choose a new password, by email. */
export function ForgotPassword() {
  return (
    <EmailLinkRequest
      title="Reset your password"
      sub="Enter the email you sign in with. We'll send you a link to choose a new password."
      button="Send reset link"
      send={(email) => passwordApi.forgot(email)}
      sent={(to) => ({
        sub: (
          <>
            If <b>{to}</b> has a Pultly account, we sent it a link to choose a new password. The link works for one hour.
          </>
        ),
        hint: 'Nothing there? Check your spam folder, or send it again. If the account signs in with Google, the email says so instead.',
      })}
      back={{ question: 'Remembered it?', label: 'Back to sign in' }}
      testId="forgot"
    />
  );
}

const PROBLEM_TITLES: Record<SignupProblem['code'], string> = {
  invalid: "This link doesn't work",
  expired: 'This link has expired',
  used: 'This link was already used',
  exists: 'You already have an account',
};

type LinkState = { kind: 'checking' } | { kind: 'password'; email: string } | { kind: 'problem'; problem: SignupProblem };

const asProblem = (err: unknown): SignupProblem | null => {
  if (!(err instanceof ApiError) || (err.status !== 410 && err.status !== 409)) return null;
  const body = err.body as Partial<SignupProblem> | null;
  return body?.code ? { code: body.code, message: body.message ?? err.message, email: body.email } : null;
};

/** The server refused the password itself (400 `{ code: 'password' }`: too weak, too common, used before). */
const refusedPassword = (err: unknown) => err instanceof ApiError && err.status === 400 && (err.body as { code?: unknown } | null)?.code === 'password';

const problemOr = (err: unknown): LinkState => {
  const problem = asProblem(err);
  return { kind: 'problem', problem: problem ?? { code: 'invalid', message: `${errorText(err)}. Try the link again in a moment.` } };
};

/**
 * The page an emailed link opens (#<token>): only a working link leads to choosing a password;
 * then the account is created or its password changed, and the user is signed in.
 */
function ChoosePassword({
  check,
  complete,
  title,
  sub,
  passwordLabel,
  button,
  busyText,
  again,
  signInNotice,
  onSignedIn,
  testId,
}: {
  check: (token: string) => Promise<{ email: string }>;
  complete: (token: string, password: string) => Promise<LinkDone>;
  title: string;
  /** The line under the title, the email in semibold. */
  sub: (email: ReactNode) => ReactNode;
  passwordLabel: string;
  button: string;
  busyText: string;
  /** Where "Send a new email" goes. */
  again: string;
  signInNotice: string;
  onSignedIn: () => void;
  /** Prefix of the test ids: `<testId>-password`, `-confirm`, `-submit`. */
  testId?: string;
}) {
  const navigate = useNavigate();
  const [token] = useState(() => window.location.hash.slice(1));
  const [state, setState] = useState<LinkState>({ kind: 'checking' });
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  // The field the problem is about gets the red ring until it is edited.
  const [bad, setBad] = useState<'password' | 'confirm' | null>(null);
  const [busy, setBusy] = useState(false);
  const id = (part: string) => (testId ? `${testId}-${part}` : `choose-${part}`);

  useEffect(() => {
    if (!token) return setState({ kind: 'problem', problem: { code: 'invalid', message: 'The link is incomplete. Open it from the email again, or ask for a new one.' } });
    check(token).then(
      ({ email }) => setState({ kind: 'password', email }),
      (err: unknown) => setState(problemOr(err)),
    );
  }, [token, check]);

  const submit = async (e: FormEvent, email: string) => {
    e.preventDefault();
    if (password.length < 8) {
      setBad('password');
      return setError('Use at least 8 characters.');
    }
    if (password !== confirm) {
      setBad('confirm');
      return setError("The two passwords don't match.");
    }
    setBusy(true);
    setError('');
    setBad(null);
    try {
      const done = await complete(token, password);
      if (done.accessToken) {
        adoptSession({ accessToken: done.accessToken, expiresIn: done.expiresIn ?? 3600 });
        return onSignedIn();
      }
      // The password is set, but signing in didn't work just now: the sign-in page takes over.
      navigate('/login', { replace: true, state: { email, notice: signInNotice } });
    } catch (err) {
      setBusy(false);
      if (asProblem(err)) return setState(problemOr(err));
      // A password the server refuses (too weak, too common, CD-599) is about the password field, like our own 8-character check.
      if (refusedPassword(err)) setBad('password');
      setError(tooMany(err));
    }
  };

  if (state.kind === 'checking') return <Centered title="Checking your link…" />;
  if (state.kind === 'problem') {
    const { code, message, email } = state.problem;
    const newEmail = code === 'invalid' || code === 'expired';
    return (
      <Centered title={PROBLEM_TITLES[code]} sub={message} badge="clock">
        {/* Which problem this is, for tests (CD-596); display: contents keeps the card's gap between the buttons. */}
        <div data-testid="link-problem" data-code={code} style={{ display: 'contents' }}>
          {newEmail && (
            <button type="button" className="btn btn-primary" onClick={() => navigate(again, { replace: true, state: { email: email ?? '' } })}>
              Send a new email
            </button>
          )}
          <button type="button" className={newEmail ? 'btn btn-secondary' : 'btn btn-primary'} onClick={() => navigate('/login', { replace: true, state: { email: email ?? '' } })}>
            Sign in
          </button>
        </div>
      </Centered>
    );
  }
  const { email } = state;
  return (
    <Centered title={title} sub={sub(<b>{email}</b>)}>
      <form className="au-form" onSubmit={(e) => void submit(e, email)}>
        {/* For password managers: the account the new password belongs to. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <div className="form-label">
          <label htmlFor={id('password')}>{passwordLabel}</label>
          <PasswordInput
            id={id('password')}
            autoFocus
            autoComplete="new-password"
            value={password}
            onChange={(value) => {
              setPassword(value);
              if (bad === 'password') setBad(null);
            }}
            placeholder="At least 8 characters"
            bad={bad === 'password'}
            testId={id('password')}
          />
        </div>
        <div className="form-label">
          <label htmlFor={id('confirm')}>Confirm password</label>
          <PasswordInput
            id={id('confirm')}
            autoComplete="new-password"
            value={confirm}
            onChange={(value) => {
              setConfirm(value);
              if (bad === 'confirm') setBad(null);
            }}
            placeholder="Type it again"
            bad={bad === 'confirm'}
            testId={id('confirm')}
          />
        </div>
        <Problem>{error}</Problem>
        <button type="submit" className="btn btn-primary" disabled={busy} data-testid={id('submit')}>
          {busy ? busyText : button}
        </button>
      </form>
    </Centered>
  );
}

/** /signup/verify#<token>: the link from the confirmation email. */
export function VerifySignup({ onSignedIn }: { onSignedIn: () => void }) {
  return (
    <ChoosePassword
      check={signupApi.check}
      complete={signupApi.complete}
      title="Choose your password"
      sub={(email) => <>Email confirmed: {email}. Choose a password to finish creating your account.</>}
      passwordLabel="Password"
      button="Create account"
      busyText="Creating your account…"
      again="/signup"
      signInNotice="Your account is ready. Sign in with the password you just chose."
      onSignedIn={onSignedIn}
      testId="verify"
    />
  );
}

/** /reset-password#<token>: the link from the "Reset your Pultly password" email. */
export function ResetPassword({ onSignedIn }: { onSignedIn: () => void }) {
  return (
    <ChoosePassword
      check={passwordApi.check}
      complete={passwordApi.reset}
      title="Choose a new password"
      sub={(email) => <>For {email}. Once it's saved, you're signed in with it.</>}
      passwordLabel="New password"
      button="Save password"
      busyText="Saving…"
      again="/forgot-password"
      signInNotice="Your new password is saved. Sign in with it."
      onSignedIn={onSignedIn}
      testId="reset"
    />
  );
}
