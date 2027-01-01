import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { ChatChipView, ChatMessage, TellWodiChat as TellWodiChatState } from './useTellWodiChat';
import { CHAT_MESSAGE_ATTR, TYPING_ROW_ID, useChatViewport } from './useChatViewport';
import { Receipts, ThreadHistory } from './ThreadHistory';
import { ChatPanelCard } from './ChatPanelCard';
import { ChatMoveSteps } from './ChatMoveSteps';
import { ChatPoster } from './ChatPoster';
import { ChatBoardPreview } from './ChatBoardPreview';
import { ChatPickCard } from './ChatPickCard';
import { ChatLadderCard } from './ChatLadderCard';
import { useCelebrationTakeover } from './useCelebrationTakeover';
import { WodiText } from './WodiText';
import { UnfinishedPosterTile } from '../home/UnfinishedPosterTile';
import { useThreadHistory, type WodiThread } from './useWodiThread';
import { useBoardPicker } from '../../hooks/useBoardPicker';
import { useVoiceInput } from '../../hooks/useVoiceInput';
import { BoardPicker } from '../ui/BoardPicker';
import { MicIcon } from '../ui/MicIcon';
import type { ChatStart } from './chatStart';
import type { WorkoutWithStats } from '../../hooks/useWorkouts';
import type { PlannedWorkout } from '../../types';
import styles from './TellWodiChat.module.css';

interface TellWodiChatProps {
  chat: TellWodiChatState;
  /** What Today opened the chat with; `onStarted` says it's been used. */
  start: ChatStart | null;
  onStarted: () => void;
  /** No poster yet: the first camera tap gets the tip. */
  isNew: boolean;
  /** The ongoing thread drawn above this conversation. */
  thread: WodiThread;
  onBack: () => void;
  onOpenWorkout: (workout: WorkoutWithStats) => void;
  /** A workout just logged here: its poster takes the screen once, Back returns to the chat. */
  onCelebrate: (workout: WorkoutWithStats) => void;
  onOpenPlanned: (planned: PlannedWorkout) => void;
}

/**
 * The Tell Wodi screen: a message thread and a composer. Renders what useTellWodiChat returns and
 * nothing more — every decision about what to ask lives in the hook.
 */
export function TellWodiChat({ chat, start, onStarted, isNew, thread, onBack, onOpenWorkout, onCelebrate, onOpenPlanned }: TellWodiChatProps) {
  const [draft, setDraft] = useState(start?.draft ?? '');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const { messages, busy, send, tapChip, editBoard, changeAnswer, finished, placeholder, hasBoard, openPanelId } = chat;
  // A picked or shot board goes straight to Wodi, the same as picking one on Today — with
  // whatever was already typed in the box riding along.
  const { openCamera, openLibrary, picker } = useBoardPicker((file) => {
    voice.cancel();
    send(draft, file);
    setDraft('');
  }, isNew);
  // Speaking writes into the message box, to read over and send like anything typed.
  const voice = useVoiceInput(setDraft);
  const toggleVoice = (): void => {
    if (voice.listening) voice.finish();
    else if (!voice.start(draft)) inputRef.current?.focus();
  };
  useEffect(() => {
    if (!start) return;
    if (start.listen) voice.start('');
    else if (start.draft) inputRef.current?.focus();
    onStarted();
    // Once, as the chat opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The open card's dock sits under the message box — one surface, the pad in the keyboard's place.
  const [dockHost, setDockHost] = useState<HTMLDivElement | null>(null);
  // Typing instead of the pad (the message box tapped), for this card only: the next card opens on its pad.
  const [typingFor, setTypingFor] = useState<string | null>(null);
  // "Change workout": its words go in the message box to change and send; the pad steps aside.
  const startEditing = (): void => {
    setDraft(editBoard());
    if (openPanelId) setTypingFor(openPanelId);
    inputRef.current?.focus();
  };
  // Every chip tap goes through here — "Change workout" is the box's to handle, the rest the chat's.
  const tap = (messageId: string, chip: ChatChipView): void => {
    if (chip.action === 'edit-board') startEditing();
    else tapChip(messageId, chip);
  };
  const docked = openPanelId != null && typingFor !== openPanelId;
  // The board you still owe, one tap away however far the thread scrolls — not while this chat is on a board.
  const pinned = hasBoard ? null : thread.pinned;
  // Every change that adds height to the thread: a message, a chip row going away, "typing…".
  // Opening: until the thread's first read and Wodi's first line are both in, Wodi is "typing" and
  // nothing else is drawn. Everything then lands in one step — no opener swapped out, and no
  // history arriving late above a reopened board and shoving it down (on a cold first open the
  // thread read takes a moment longer than the board). The viewport sees exactly what is drawn.
  const warming = !thread.ready || messages.length === 0;
  const shown = warming ? [] : messages;
  const typing = busy === 'reading-board' || busy === 'thinking' || warming;
  const { threadRef, contentRef, spacerRef, onThreadScroll, screenStyle } = useChatViewport(shown, typing);
  const history = useThreadHistory(thread, shown);

  const canSend = draft.trim().length > 0 && busy !== 'saving';
  const submit = (): void => {
    if (!canSend) return;
    voice.cancel();
    // Your message goes to the top of the screen and the reply fills in under it (useChatViewport).
    send(draft);
    setDraft('');
  };

  /** The opening's day opens its poster here too — the same message as on Today. */
  const headlineLink = (headline: ChatMessage['headline']): { text: string; onOpen: () => void } | undefined => {
    const workout = headline?.link ? thread.workoutById(headline.link.workoutId) : undefined;
    return headline?.link && workout ? { text: headline.link.label, onOpen: () => onOpenWorkout(workout) } : undefined;
  };

  /** A cheer carries its workout's poster — full size with Share only while just logged here (takeover.fullPosterId). */
  const cheeredWorkout = (headline: ChatMessage['headline']): WorkoutWithStats | undefined =>
    (headline?.posterId ? thread.workoutById(headline.posterId) : undefined);
  const takeover = useCelebrationTakeover(messages, (m) => cheeredWorkout(m.headline), onCelebrate);

  const typingLabel = busy === 'reading-board' ? 'Reading the board… this can take a minute' : busy === 'thinking' ? null : undefined;

  return (
    <div className={styles.screen} style={screenStyle}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={onBack} aria-label="Back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <h1 className={styles.title}>wodi<span className={styles.titleDot}>.</span></h1>
      </header>

      <div className={styles.thread} ref={threadRef} onScroll={onThreadScroll}>
        <div className={styles.threadContent} ref={contentRef}>
        {!warming && <ThreadHistory thread={thread} items={history} onOpenWorkout={onOpenWorkout} />}
        <AnimatePresence initial={false}>
          {shown.map((message) => (
            <motion.div
              key={message.id}
              className={message.from === 'me' ? styles.rowMe : styles.rowWodi}
              {...{ [CHAT_MESSAGE_ATTR]: message.id }}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
            >
              <div
                className={[
                  message.from === 'me' ? styles.bubbleMe : styles.bubbleWodi,
                  message.answered ? styles.bubbleAnswered : '',
                ].join(' ')}
              >
                {message.imageUrl && <img className={styles.photo} src={message.imageUrl} alt="Workout board" />}
                {!message.imageUrl && message.hadPhoto && <p className={styles.photoNote}>Board photo</p>}
                {message.text && (
                  <p className={styles.text}>
                    {message.from === 'me' ? message.text : (
                      <WodiText
                        text={message.text}
                        highlight={message.headline ? message.headline.highlight : undefined}
                        link={headlineLink(message.headline)}
                      />
                    )}
                  </p>
                )}
                {message.hint && !message.answered && <p className={styles.hint}>{message.hint}</p>}
                {message.suggestions && (
                  <ul className={styles.suggestions}>
                    {message.suggestions.map((s) => (
                      <li key={s.movement} className={styles.suggestion}>
                        <span className={styles.suggestionName}>{s.movement}</span>
                        {s.last && (
                          <span className={styles.suggestionLine}>
                            Last time: {s.last.load} ({s.last.date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })})
                          </span>
                        )}
                        {s.related.map((r) => (
                          <span key={r.movement} className={styles.suggestionLine}>
                            {r.movement}: {r.load} ({r.date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })})
                          </span>
                        ))}
                        {s.rx && <span className={styles.suggestionLine}>Board says: {s.rx}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {message.slotIds && !finished && (
                <button
                  type="button"
                  className={styles.change}
                  disabled={busy != null}
                  onClick={() => { changeAnswer(message.id); }}
                >
                  Change
                </button>
              )}
              <Receipts ids={message.receipts} thread={thread} onOpenWorkout={onOpenWorkout} />
              {message.earned && (
                <div className={styles.earned}>
                  <span className={styles.ep}>+{Math.round(message.earned.ep)} EP</span>
                  {message.earned.pr && <span className={styles.pr}>PR</span>}
                </div>
              )}
              {(() => {
                const cheered = cheeredWorkout(message.headline);
                // A poster about to take the screen isn't drawn here first — no small poster jumping to full screen.
                if (!cheered || takeover.waiting(cheered.id)) return null;
                // Full size only for the workout just logged here; any other cheer carries its poster as a small card.
                return message.id === takeover.fullPosterId
                  ? <ChatPoster workout={cheered} onOpen={() => onOpenWorkout(cheered)} />
                  : <Receipts ids={[cheered.id]} thread={thread} onOpenWorkout={onOpenWorkout} />;
              })()}
              {message.board && (
                <div className={styles.board}>
                  {/* Tapping the board itself is "this one" — once, while the question is open. */}
                  <UnfinishedPosterTile
                    poster={message.board}
                    onOpen={() => {
                      const yes = message.chips?.find((c) => c.action === 'this-board');
                      if (yes && !message.answered && busy == null) { tap(message.id, yes); }
                    }}
                  />
                </div>
              )}
              {message.preview && <ChatBoardPreview preview={message.preview} />}
              {message.ladder && !message.answered && (
                <ChatLadderCard ladder={message.ladder} disabled={busy != null} onAnswer={(chip) => { tap(message.id, chip); }} />
              )}
              {message.pick && !message.answered && (
                <ChatPickCard pick={message.pick} disabled={busy != null} onAnswer={(chip) => { tap(message.id, chip); }} />
              )}
              {message.panel?.byMove && (
                <ChatMoveSteps
                  panel={message.panel}
                  locked={message.answered === true}
                  disabled={busy != null}
                  dockHost={dockHost}
                  dockHidden={typingFor === message.id}
                  onTypeInstead={() => inputRef.current?.focus()}
                  onSubmit={(reply) => { tap(message.id, reply); }}
                />
              )}
              {message.panel && !message.panel.byMove && (
                <ChatPanelCard
                  panel={message.panel}
                  locked={message.answered === true}
                  disabled={busy != null}
                  dockHost={dockHost}
                  dockHidden={typingFor === message.id}
                  onTypeInstead={() => inputRef.current?.focus()}
                  onHide={() => setTypingFor(message.id)}
                  onSubmit={(label, answers) => { tap(message.id, { label, answers }); }}
                  secondaries={(message.cardChips ?? []).map((chip) => ({ label: chip.label, onClick: () => { tap(message.id, chip); } }))}
                />
              )}
              {message.chips && !message.answered && (
                <div className={styles.chips}>
                  {message.chips.map((chip) => (
                    <motion.button
                      key={chip.label}
                      type="button"
                      className={
                        chip.action === 'remember' ? styles.chipPrimary
                          : chip.label === 'Skip' || chip.action === 'not-now' ? styles.chipSkip
                          : styles.chip
                      }
                      whileTap={{ scale: 0.97 }}
                      disabled={busy != null}
                      onClick={() => { tap(message.id, chip); }}
                    >
                      {chip.label}
                    </motion.button>
                  ))}
                </div>
              )}
            </motion.div>
          ))}
          {typing && (
            <motion.div key="typing" className={styles.rowWodi} {...{ [CHAT_MESSAGE_ATTR]: TYPING_ROW_ID }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <div className={styles.bubbleWodi} aria-live="polite">
                {typingLabel ? (
                  <p className={styles.text}>{typingLabel}</p>
                ) : (
                  <span className={styles.typing} aria-label="Wodi is typing">
                    <span /><span /><span />
                  </span>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        </div>
        {/* Room under the newest turn so it can sit at the top while the reply fills in. */}
        <div ref={spacerRef} aria-hidden="true" />
      </div>

      <footer className={`${styles.composer} ${docked ? styles.composerDocked : ''}`}>
        {pinned && (
          <button type="button" className={styles.pinned} onClick={() => onOpenPlanned(pinned.board)}>
            {/* The unfinished poster in miniature — the same one that leads Today's rail. */}
            <span className={styles.pinnedThumb} aria-hidden="true"><span className={styles.pinnedThumbBlank} /></span>
            <span className={styles.pinnedText}>
              <span className={styles.pinnedTitle}>{pinned.title}</span>
              <span className={styles.pinnedMeta}>{pinned.saved}</span>
            </span>
            <span className={styles.pinnedAction}>{pinned.add}</span>
          </button>
        )}
        {voice.notice && <p className={styles.voiceNotice} role="status">{voice.notice}</p>}
        {/* While a card is open the message box steps away — "Type instead" on the dock brings it back.
            Kept mounted (only out of sight) so that tap can focus it and the keyboard comes up. */}
        <div className={`${styles.composerRow} ${docked ? styles.composerRowAway : ''}`}>
          {docked ? null : openPanelId ? (
            // Typing instead of a card's pad — one tap back to it.
            <button type="button" className={styles.iconButton} onClick={() => setTypingFor(null)} aria-label="Back to the number pad">
              <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
                <circle cx="4" cy="4" r="1.6" /><circle cx="9" cy="4" r="1.6" /><circle cx="14" cy="4" r="1.6" />
                <circle cx="4" cy="9" r="1.6" /><circle cx="9" cy="9" r="1.6" /><circle cx="14" cy="9" r="1.6" />
                <circle cx="4" cy="14" r="1.6" /><circle cx="9" cy="14" r="1.6" /><circle cx="14" cy="14" r="1.6" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => openLibrary()}
              aria-label="Send Wodi a board from your photos"
              disabled={busy === 'saving'}
            >
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M9 2v14M2 9h14" />
              </svg>
            </button>
          )}
          <BoardPicker {...picker} />
          <span className={styles.inputWrap}>
          <textarea
            ref={inputRef}
            className={styles.input}
            rows={1}
            placeholder={voice.listening ? 'Listening…' : placeholder}
            value={draft}
            onChange={(e) => { voice.cancel(); setDraft(e.target.value); }}
            // Tapping the box is typing: the keyboard comes up, the pad steps aside — and comes back
            // when the keyboard goes away with nothing written.
            onFocus={() => { if (openPanelId) setTypingFor(openPanelId); }}
            onBlur={() => { if (!draft.trim()) setTypingFor(null); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <button
            type="button"
            className={voice.listening ? `${styles.mic} ${styles.micOn}` : styles.mic}
            onClick={toggleVoice}
            disabled={busy === 'saving'}
            aria-label={voice.listening ? 'Stop listening' : 'Speak to Wodi'}
            aria-pressed={voice.listening}
          >
            <MicIcon />
          </button>
          </span>
          {/* On a board the message box is for answers — send, never the camera. */}
          {docked ? null : canSend || hasBoard ? (
            <motion.button type="button" className={styles.primaryAction} onClick={submit} disabled={!canSend} whileTap={{ scale: 0.94 }} aria-label="Send">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5 12h13M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </motion.button>
          ) : (
            <motion.button
              type="button"
              className={styles.primaryAction}
              onClick={() => openCamera()}
              disabled={busy === 'saving'}
              whileTap={{ scale: 0.94 }}
              aria-label="Send Wodi a photo of the board"
            >
              <svg width="22" height="20" viewBox="0 0 22 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 6h4l2-3h6l2 3h4v12H2z" />
                <circle cx="11" cy="11.5" r="3.5" />
              </svg>
            </motion.button>
          )}
        </div>
        <div ref={setDockHost} />
      </footer>
    </div>
  );
}
