import { useState } from 'react';
import { motion } from 'framer-motion';
import { FirebaseError } from 'firebase/app';
import { useAuth } from '../context/AuthContext';
import { useEmailCodeSignIn, type EmailCodeSignIn } from '../hooks/useEmailCodeSignIn';
import { WODI_PLUGIN_URL } from '../utils/wodiPlugin';
import styles from './LoginScreen.module.css';

// Off until the Apple provider is configured in Firebase — see .env.example.
const APPLE_SIGN_IN_ENABLED = import.meta.env.VITE_APPLE_SIGN_IN === 'true';

function describeSignInError(err: unknown): string {
  const code = err instanceof FirebaseError ? err.code : undefined;
  return code ? `Failed to sign in. (${code})` : 'Failed to sign in. Please try again.';
}

export function LoginScreen() {
  const { signInWithGoogle, signInWithApple } = useAuth();
  const [loading, setLoading] = useState<'google' | 'apple' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const emailSignIn = useEmailCodeSignIn();

  const handleGoogleSignIn = async () => {
    setLoading('google');
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(describeSignInError(err));
      console.error(err);
    } finally {
      setLoading(null);
    }
  };

  const handleAppleSignIn = async () => {
    setLoading('apple');
    setError(null);
    try {
      await signInWithApple();
    } catch (err) {
      setError(describeSignInError(err));
      console.error(err);
    } finally {
      setLoading(null);
    }
  };

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <PosterFan />

        <motion.div
          className={styles.content}
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
        >
          <div className={styles.brand}>
            <span className={styles.brandMark} aria-hidden="true">W</span>
            <span className={styles.brandName}>wodi<span className={styles.dot}>.</span></span>
          </div>

          <h1 className={styles.headline}>Your<br />training<br />buddy<span className={styles.dot}>.</span></h1>
          <p className={styles.pitch}>Chat with Wodi about your CrossFit. It reads your box's board, remembers every workout and knows your numbers.</p>

          <motion.div
            className={styles.actions}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.12, ease: 'easeOut' }}
          >
            {emailSignIn.step !== 'closed' ? (
              <EmailCodeForm signIn={emailSignIn} />
            ) : (
              <>
                <button
                  type="button"
                  className={styles.googleButton}
                  onClick={handleGoogleSignIn}
                  disabled={loading !== null}
                >
                  <span className={styles.googleMark} aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="14" height="14">
                      <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                      <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                    </svg>
                  </span>
                  {loading === 'google' ? 'Connecting...' : 'Continue with Google'}
                </button>

                {APPLE_SIGN_IN_ENABLED && (
                  <button
                    type="button"
                    className={styles.outlineButton}
                    onClick={handleAppleSignIn}
                    disabled={loading !== null}
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                      <path
                        fill="currentColor"
                        d="M16.37 1.43c0 1.14-.41 2.2-1.12 3.02-.86.96-2.26 1.7-3.56 1.6a4.3 4.3 0 0 1-.03-.5c0-1.1.48-2.28 1.17-3.05.76-.86 2.08-1.5 3.54-1.57v.5Zm4.3 16.16c-.35.82-.76 1.58-1.24 2.28-.66.98-1.2 1.66-1.62 2.05-.64.64-1.33.97-2.09 1-.55 0-1.2-.16-1.96-.47-.77-.31-1.48-.47-2.13-.47-.67 0-1.39.16-2.17.47-.78.31-1.41.48-1.9.5-.73.03-1.44-.31-2.11-1.03-.43-.4-.99-1.1-1.67-2.1-.73-1.05-1.33-2.26-1.8-3.63-.5-1.47-.75-2.9-.75-4.28 0-1.58.34-2.94 1.02-4.08.53-.92 1.25-1.65 2.15-2.18a5.81 5.81 0 0 1 2.9-.83c.57 0 1.32.18 2.24.53.92.36 1.52.54 1.78.54.2 0 .86-.2 1.98-.61 1.05-.38 1.93-.54 2.65-.49 1.95.16 3.42.93 4.4 2.3-1.74 1.05-2.6 2.52-2.58 4.4.01 1.46.54 2.67 1.57 3.63.47.45 1 .8 1.58 1.04-.13.39-.28.78-.44 1.16Z"
                      />
                    </svg>
                    {loading === 'apple' ? 'Connecting...' : 'Continue with Apple'}
                  </button>
                )}

                <button
                  type="button"
                  className={styles.outlineButton}
                  onClick={emailSignIn.open}
                  disabled={loading !== null}
                >
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <rect x="2.5" y="4.5" width="15" height="11" rx="2" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M3 6l7 5 7-5" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                  </svg>
                  Continue with email
                </button>

                <a
                  className={styles.pluginButton}
                  href={WODI_PLUGIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Try Wodi in ChatGPT <span aria-hidden="true">↗</span>
                </a>

                {error && (
                  <motion.p className={styles.error} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    {error}
                  </motion.p>
                )}
              </>
            )}
          </motion.div>

          {/* New tab: in the installed app a same-tab link would leave no way back. */}
          <p className={styles.legal}>
            By continuing you agree to our{' '}
            <a href="/terms.html" target="_blank" rel="noopener">Terms</a>
            {' '}and{' '}
            <a href="/privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.
          </p>
        </motion.div>
      </div>

      <AboutWodi />
    </main>
  );
}

interface Pitch {
  title: string;
  body: string;
}

const STEPS: readonly Pitch[] = [
  { title: 'Snap the board', body: "Take a photo of the whiteboard at your box. Wodi reads the whole workout — rounds, reps, weights, the women's and men's columns." },
  { title: 'Chat about how it went', body: 'Your time, your rounds, your weights — in your own words. Wodi asks only what it needs, and the likely answer is one tap.' },
  { title: 'Get your poster', body: 'Every session becomes a poster worth sharing — your result up front, the workout written out so anyone can follow it.' },
];

const BUDDY: readonly Pitch[] = [
  { title: 'Remembers everything', body: 'Every workout, weight and time stays with Wodi. Nothing is lost when the chat ends.' },
  { title: 'Advice from your own numbers', body: 'Ask what to load today, when you last did a movement, or how you are trending — Wodi answers from your training, not from a guess.' },
  { title: "Reads your box's board", body: 'One photo of the whiteboard and Wodi has the whole workout — no typing it out.' },
  { title: 'Spots your PRs', body: 'Lifts and benchmark WODs like Fran and Cindy. A new best gets noticed and celebrated.' },
  { title: 'Sees your week', body: 'Weekly and monthly recaps show what you trained and which parts of your body worked.' },
  { title: 'Gets partner WODs', body: 'Split the work with a partner and Wodi saves what you did, not the team total.' },
];

/** What Wodi is, below the ways in — what a first-time visitor (and a search engine) reads on scroll. */
function AboutWodi() {
  return (
    <div className={styles.about}>
      <section className={styles.block} aria-labelledby="about-how">
        <h2 id="about-how" className={styles.eyebrow}>How it works</h2>
        <ol className={styles.steps}>
          {STEPS.map((step, index) => (
            <li key={step.title} className={styles.step}>
              <span className={styles.stepNumber} aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <div>
                <h3 className={styles.itemTitle}>{step.title}</h3>
                <p className={styles.itemBody}>{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.block} aria-labelledby="about-buddy">
        <h2 id="about-buddy" className={styles.eyebrow}>More than an AI chat</h2>
        <p className={styles.blockLead}>Any chatbot can talk about CrossFit. Wodi knows your CrossFit — it keeps your training, so every answer starts from what you've actually done.</p>
        <ul className={styles.cards}>
          {BUDDY.map(item => (
            <li key={item.title} className={styles.card}>
              <h3 className={styles.itemTitle}>{item.title}</h3>
              <p className={styles.itemBody}>{item.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <footer className={styles.footer}>
        <p className={styles.closer}>Frame the win<span className={styles.dot}>.</span></p>
        <button
          type="button"
          className={styles.googleButton}
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          Get started
        </button>
        <p className={styles.footerLinks}>
          <span className={styles.wordmark}>wodi<span className={styles.dot}>.</span>fit</span>
          <a href="/wods/">Benchmark WODs</a>
          <a href="/terms.html">Terms</a>
          <a href="/privacy.html">Privacy</a>
        </p>
      </footer>
    </div>
  );
}

/** Three posters fanned behind the headline — what Wodi makes, shown before a word is read. */
function PosterFan() {
  return (
    <div className={styles.fan} aria-hidden="true">
      <div className={styles.stage}>
        <div className={`${styles.poster} ${styles.posterGrid}`}>
          <span className={styles.chip}>FOR TIME</span>
          <span className={styles.posterTitle}>ENDURANCE</span>
          <span className={styles.posterSub}>6 ROUNDS</span>
          <div className={styles.posterLines}>
            <span>1.2km Echo Bike ⇄ Run</span><span>20 Goblet Lunges</span><span>16 KB Swings</span><span>12 Push-ups</span>
          </div>
          <span className={styles.posterScore}>25:20</span>
        </div>

        <div className={`${styles.poster} ${styles.posterYellow}`}>
          <span className={styles.chip}>AMRAP 20</span>
          <span className={styles.posterTitle}>CINDY</span>
          <div className={styles.posterLines}>
            <span>5 Pull-ups</span><span>10 Push-ups</span><span>15 Air Squats</span>
          </div>
          <span className={styles.posterLabel}>ROUNDS</span>
          <span className={styles.posterScore}>18+7</span>
        </div>

        <div className={`${styles.poster} ${styles.posterCream}`}>
          <div className={styles.creamBody}>
            <div className={styles.creamHead}>
              <span className={styles.chip}>FOR TIME</span>
              <span className={styles.rule} />
              <span className={styles.ep}>151 EP</span>
            </div>
            <span className={styles.creamTitle}>FRAN</span>
            <span className={styles.posterSub}>21 – 15 – 9</span>
            <div className={styles.creamRows}>
              <span>Thrusters · 42.5kg</span><span>Pull-ups</span>
            </div>
            <div className={styles.creamHero}>
              <span className={styles.heroDisc} />
              <span className={styles.posterLabel}>MY TIME</span>
              <span className={styles.creamScore}>4:12</span>
            </div>
          </div>
          {/* A sample of a real poster, so it signs off like one: the address, not the name. */}
          <div className={styles.creamFoot}>wodi<span className={styles.dot}>.</span>fit</div>
        </div>
      </div>
      <div className={styles.fade} />
    </div>
  );
}

/** Ask for the address, then the 6-digit code from the email. All state lives in useEmailCodeSignIn. */
function EmailCodeForm({ signIn }: { signIn: EmailCodeSignIn }) {
  const onCodeStep = signIn.step === 'code';
  return (
    <motion.form
      key={signIn.step}
      className={styles.emailForm}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      onSubmit={event => {
        event.preventDefault();
        void (onCodeStep ? signIn.verifyCode() : signIn.sendCode());
      }}
    >
      {onCodeStep ? (
        <>
          <label className={styles.fieldLabel} htmlFor="login-code">Enter the 6-digit code</label>
          <input
            id="login-code"
            className={`${styles.field} ${styles.codeField}`}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="••••••"
            value={signIn.code}
            onChange={event => signIn.setCode(event.target.value)}
            disabled={signIn.busy !== null}
            autoFocus
          />
          {signIn.notice && <p className={styles.notice}>{signIn.notice}</p>}
        </>
      ) : (
        <>
          <label className={styles.fieldLabel} htmlFor="login-email">Your email</label>
          <input
            id="login-email"
            className={styles.field}
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@example.com"
            value={signIn.email}
            onChange={event => signIn.setEmail(event.target.value)}
            disabled={signIn.busy !== null}
            autoFocus
          />
        </>
      )}

      <button
        type="submit"
        className={styles.googleButton}
        disabled={signIn.busy !== null || (onCodeStep ? signIn.code.length !== 6 : !signIn.email.trim())}
      >
        {signIn.busy === 'sending' ? 'Sending...'
          : signIn.busy === 'verifying' ? 'Signing in...'
          : onCodeStep ? 'Sign in' : 'Send me a code'}
      </button>

      {signIn.error && (
        <motion.p className={styles.error} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          {signIn.error}
        </motion.p>
      )}

      <div className={styles.emailLinks}>
        {onCodeStep ? (
          <>
            <button type="button" className={styles.textLink} onClick={signIn.changeEmail} disabled={signIn.busy !== null}>
              Use a different email
            </button>
            <button type="button" className={styles.textLink} onClick={() => void signIn.sendCode()} disabled={signIn.busy !== null}>
              Send a new code
            </button>
          </>
        ) : (
          <button type="button" className={styles.textLink} onClick={signIn.close} disabled={signIn.busy !== null}>
            Other ways to sign in
          </button>
        )}
      </div>
    </motion.form>
  );
}
