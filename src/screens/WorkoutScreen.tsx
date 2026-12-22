import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { AnimatePresence, motion, useMotionValue, animate as fmAnimate } from 'framer-motion';
import { ChatTranscriptSheet } from '../components/tellWodi/ChatTranscriptSheet';
import styles from './WorkoutScreen.module.css';
import type { RewardData } from '../types';
import { useCelebrationData } from '../hooks/useCelebrationData';
import { usePosterCustomization } from '../hooks/usePosterCustomization';
import { useWorkoutCorrection } from '../hooks/useWorkoutCorrection';
import { getFace, DEFAULT_FACE_ID } from '../components/celebration/faces/registry';
import {
  DEFAULT_CELEBRATION_STICKER_CONFIG,
  fetchCelebrationStickerConfig,
  type CelebrationStickerConfig,
} from '../services/celebrationStickerConfig';
import { removeWorkout, type WorkoutWithStats } from '../hooks/useWorkouts';
import { useDeleteSheet } from '../hooks/useDeleteSheet';
import { useAuth } from '../context/AuthContext';
import { DeleteActionSheet } from '../components/ui/DeleteActionSheet';
import { lockGestureAxis, type GestureAxis } from '../utils/gestureAxis';

// ============================================
// Props
// ============================================

interface WorkoutScreenProps {
  mode: 'reward' | 'detail';
  /** Direction the poster slides in from on mount (for swipe navigation) */
  enterFrom?: 'top' | 'bottom';

  // Reward mode
  rewardData?: RewardData;
  onDone?: () => void;
  onEdit?: () => void;

  // Detail mode
  workout?: WorkoutWithStats;
  /** Opened right after logging (the chat's celebration): the poster performs itself once. */
  justLogged?: boolean;
  onBack?: () => void;
  onEditWorkout?: () => void;

  // Detail-mode navigation
  /** Navigate to the previous workout in the sorted list (swipe down) */
  onPrevWorkout?: () => void;
  /** Navigate to the next workout in the sorted list (swipe up) */
  onNextWorkout?: () => void;
}

// ============================================
// Confetti (reward mode entrance)
// ============================================

const CONFETTI_COLORS = ['#00f2ff', '#ff00e5', '#ffd600', '#00ff88', '#ff6b6b', '#ffffff'];

interface ConfettiParticle {
  id: number;
  x: number;
  color: string;
  delay: number;
  duration: number;
  rotation: number;
  size: number;
}

function ConfettiBurst() {
  const particles = useMemo(() => {
    const items: ConfettiParticle[] = [];
    for (let i = 0; i < 50; i++) {
      items.push({
        id: i,
        x: Math.random() * 100,
        color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
        delay: Math.random() * 0.3,
        duration: 1.5 + Math.random() * 1,
        rotation: Math.random() * 360,
        size: 4 + Math.random() * 6,
      });
    }
    return items;
  }, []);

  return (
    <div className={styles.confettiContainer}>
      {particles.map((p) => (
        <motion.div
          key={p.id}
          className={styles.confettiParticle}
          style={{
            left: `${p.x}%`,
            backgroundColor: p.color,
            width: p.size,
            height: p.size * 0.4,
          }}
          initial={{ y: -20, opacity: 1, rotate: 0 }}
          animate={{
            y: ['0vh', '100vh'],
            opacity: [1, 1, 0],
            rotate: [0, p.rotation + 360],
            x: [0, (Math.random() - 0.5) * 100],
          }}
          transition={{
            duration: p.duration,
            delay: p.delay,
            ease: 'easeIn',
          }}
        />
      ))}
    </div>
  );
}

/** Whether a touch began inside something between it and the screen that scrolls sideways. */
function startsInSideScroller(target: EventTarget, screen: Element): boolean {
  for (let el = target instanceof Element ? target : null; el && el !== screen; el = el.parentElement) {
    const overflowX = getComputedStyle(el).overflowX;
    if ((overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth) return true;
  }
  return false;
}

// ============================================
// WorkoutScreen — one visual artifact for reward + detail.
// All computation lives in useCelebrationData; this component only
// routes the data to the active celebration face and handles the
// detail-mode vertical swipe between adjacent workouts.
// ============================================

export function WorkoutScreen({
  mode,
  enterFrom,
  rewardData,
  onDone,
  onEdit,
  workout,
  onBack,
  onEditWorkout,
  onPrevWorkout,
  onNextWorkout,
  justLogged = false,
}: WorkoutScreenProps) {
  // Vertical nav swipe (TikTok-style, detail mode only)
  // Starts off-screen when arriving from a swipe, so the first frame is already at the edge —
  // setting it in the effect below painted the poster centred for a frame first (a flash).
  const navDragY = useMotionValue(
    enterFrom === 'bottom' ? window.innerHeight : enterFrom === 'top' ? -window.innerHeight : 0,
  );
  const navSwipeRef = useRef<{
    startX: number; startY: number; startY0: number; time: number; axis: GestureAxis | null;
    /** Begun inside a strip that scrolls sideways (the style chips): that strip owns the swipe. */
    inScroller: boolean;
  } | null>(null);
  const navExiting = useRef(false);
  // Swipe right to go back (detail mode): the poster follows the finger and slides off to the
  // right. On a poster of several parts that only starts from the first part — the swipe right
  // before it belongs to the parts.
  const backX = useMotionValue(0);
  const partRef = useRef(0);

  // Entrance animation: slide in from top or bottom on mount
  useEffect(() => {
    if (!enterFrom) return;
    fmAnimate(navDragY, 0, { type: 'spring', stiffness: 340, damping: 32, mass: 0.9 });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isReward = mode === 'reward';
  // Fresh off a log, by either path: the form's reward screen or the chat's celebration.
  const performOnOpen = isReward || justLogged;
  const [stickerConfig, setStickerConfig] = useState<CelebrationStickerConfig>(DEFAULT_CELEBRATION_STICKER_CONFIG);

  useEffect(() => {
    let mounted = true;
    fetchCelebrationStickerConfig().then((config) => {
      if (mounted) setStickerConfig(config);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Face registry — no flip UI yet, users always get the default handwritten face.
  // Adding a new face: create src/components/celebration/faces/YourFace/
  // and add it to the registry. faceId state here will drive switching.
  const workoutId = isReward ? rewardData?.workoutId : workout?.id;
  const { submitCorrection, sessionCorrections } = useWorkoutCorrection(workoutId);
  const celebrationData = useCelebrationData(mode, rewardData, workout, stickerConfig, sessionCorrections);
  const [faceId] = useState(DEFAULT_FACE_ID);
  const [showConversation, setShowConversation] = useState(false);
  const { savePosterCustomization } = usePosterCustomization(celebrationData.workoutId);
  const { user } = useAuth();
  const deleteSheet = useDeleteSheet(
    useCallback((id: string) => (user ? removeWorkout(user.id, id) : Promise.resolve(false)), [user]),
  );

  if (!isReward && !workout) return null;

  const FaceComponent = getFace(faceId).component;

  // Vertical prev/next swipe only exists in detail mode (reward has no adjacent workouts).
  const isDetail = !isReward;
  const swipesBack = isDetail && onBack !== undefined;

  // The one way out of a saved poster, for the back button and the swipe alike: it slides away.
  const leave = async (): Promise<void> => {
    if (navExiting.current) return;
    navExiting.current = true;
    await fmAnimate(backX, window.innerWidth, { duration: 0.22, ease: [0.4, 0, 1, 1] });
    onBack?.();
  };

  const handleNavTouchStart = (e: React.TouchEvent) => {
    if (!isDetail || navExiting.current) return;
    navSwipeRef.current = {
      startX: e.touches[0].clientX,
      startY: e.touches[0].clientY,
      startY0: navDragY.get(),
      time: Date.now(),
      axis: null,
      inScroller: startsInSideScroller(e.target, e.currentTarget),
    };
  };

  const handleNavTouchMove = (e: React.TouchEvent) => {
    const swipe = navSwipeRef.current;
    if (!swipe || navExiting.current) return;
    const dx = e.touches[0].clientX - swipe.startX;
    const dy = e.touches[0].clientY - swipe.startY;
    swipe.axis ??= lockGestureAxis(dx, dy);
    // Sideways: right from the first part goes back; anything else belongs to the parts.
    if (swipe.axis === 'x') {
      if (swipesBack && partRef.current === 0 && !swipe.inScroller) backX.set(Math.max(0, dx));
      return;
    }
    if (swipe.axis !== 'y') return;
    // Rubber-band at edges when no adjacent workout exists
    const rawY = swipe.startY0 + dy;
    if ((!onPrevWorkout && rawY > 0) || (!onNextWorkout && rawY < 0)) {
      navDragY.set(rawY * 0.12);
    } else {
      navDragY.set(rawY);
    }
  };

  const handleNavTouchEnd = async (e: React.TouchEvent) => {
    const swipe = navSwipeRef.current;
    if (!swipe || navExiting.current) return;
    navSwipeRef.current = null;
    if (swipe.axis === 'x') {
      if (!swipesBack || partRef.current !== 0 || swipe.inScroller) return;
      const dx = e.changedTouches[0].clientX - swipe.startX;
      const velX = (dx / Math.max(1, Date.now() - swipe.time)) * 1000; // px/s
      if (dx > window.innerWidth * 0.3 || (dx > 30 && velX > 500)) void leave();
      else fmAnimate(backX, 0, { type: 'spring', stiffness: 420, damping: 36 });
      return;
    }
    if (swipe.axis !== 'y') return;
    const dy = e.changedTouches[0].clientY - swipe.startY;
    const dt = Math.max(1, Date.now() - swipe.time);
    const vel = (dy / dt) * 1000; // px/s

    const DIST = 75;
    const VEL = 420;
    const h = window.innerHeight;

    if ((dy < -DIST || vel < -VEL) && onNextWorkout) {
      navExiting.current = true;
      await fmAnimate(navDragY, -h, { duration: 0.22, ease: [0.4, 0, 1, 1] });
      onNextWorkout();
    } else if ((dy > DIST || vel > VEL) && onPrevWorkout) {
      navExiting.current = true;
      await fmAnimate(navDragY, h, { duration: 0.22, ease: [0.4, 0, 1, 1] });
      onPrevWorkout();
    } else {
      // Spring back
      fmAnimate(navDragY, 0, { type: 'spring', stiffness: 420, damping: 36 });
    }
  };

  const showNavArrows = isDetail && (onPrevWorkout !== undefined || onNextWorkout !== undefined);

  return (
    <motion.div
      className={`${styles.container} ${styles.containerReward}`}
      style={isDetail ? { x: backX } : undefined}
      onTouchStart={isDetail ? handleNavTouchStart : undefined}
      onTouchMove={isDetail ? handleNavTouchMove : undefined}
      onTouchEnd={isDetail ? handleNavTouchEnd : undefined}
    >
      {isReward && <ConfettiBurst />}
      <motion.div className={styles.navLayer} style={isDetail ? { y: navDragY } : undefined}>
        {showNavArrows && onPrevWorkout && (
          <div className={`${styles.navArrowHint} ${styles.navArrowHintTop}`} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="18 15 12 9 6 15" />
            </svg>
          </div>
        )}
        <FaceComponent
          data={celebrationData}
          performOnOpen={performOnOpen}
          onBack={isReward ? onDone : swipesBack ? () => void leave() : undefined}
          onDone={onDone}
          onEdit={isReward ? onEdit : onEditWorkout}
          onPosterCustomizationChange={savePosterCustomization}
          onCorrection={submitCorrection}
          onViewConversation={isDetail && workout?.chat ? () => setShowConversation(true) : undefined}
          onDelete={isDetail && workout ? () => deleteSheet.open(workout.id) : undefined}
          onPartChange={swipesBack ? (page) => { partRef.current = page; } : undefined}
        />
      </motion.div>
      <DeleteActionSheet
        title={deleteSheet.targetId ? `Delete ${workout?.title ?? 'this workout'}?` : null}
        onDelete={async () => { if (await deleteSheet.confirm()) onBack?.(); }}
        onCancel={deleteSheet.close}
        busy={deleteSheet.busy}
        error={deleteSheet.error}
      />
      <AnimatePresence>
        {showConversation && workout?.chat && (
          <ChatTranscriptSheet
            chat={workout.chat}
            title={workout.title}
            onClose={() => setShowConversation(false)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
}
