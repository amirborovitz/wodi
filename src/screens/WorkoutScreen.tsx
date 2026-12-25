import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { AnimatePresence, motion, useMotionValue, useTransform, animate as fmAnimate } from 'framer-motion';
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
// gestures that put a saved poster away (pull down, or right from the first part).
// ============================================

export function WorkoutScreen({
  mode,
  rewardData,
  onDone,
  onEdit,
  workout,
  onBack,
  onEditWorkout,
  justLogged = false,
}: WorkoutScreenProps) {
  // Leaving a saved poster by hand: down from anywhere, or right from the first part. The poster
  // follows the finger, shrinks a touch and fades — and keeps fading as it goes, so what it was
  // opened over (Today, the Gallery, the chat) comes through.
  const closeY = useMotionValue(0);
  const navSwipeRef = useRef<{
    startX: number; startY: number; time: number; axis: GestureAxis | null;
    /** Begun inside a strip that scrolls sideways (the style chips): that strip owns the swipe. */
    inScroller: boolean;
    /**
     * The part on screen when the finger came down. A right swipe on part B turns the deck back to
     * part A before this screen sees the swipe end, so the part read then would be 0 — and the same
     * swipe that went back a part would also leave the poster.
     */
    fromFirstPart: boolean;
  } | null>(null);
  const navExiting = useRef(false);
  // Swipe right to go back (detail mode): the poster follows the finger and slides off to the
  // right. On a poster of several parts that only starts from the first part — the swipe right
  // before it belongs to the parts.
  const backX = useMotionValue(0);
  const partRef = useRef(0);
  // How far out it is, 0–1, by either way out; gone by a little over half the screen.
  const outBy = useTransform([backX, closeY], ([x, y]: number[]) =>
    Math.min(1, Math.max(0, x / window.innerWidth, y / window.innerHeight) * 1.8));
  const fade = useTransform(outBy, [0, 1], [1, 0]);
  const shrink = useTransform(outBy, [0, 1], [1, 0.92]);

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

  // Only a saved poster is left by hand; the reward screen has its own Done.
  const isDetail = !isReward;
  const swipesBack = isDetail && onBack !== undefined;

  // The one way out of a saved poster, for the back button and the swipes alike: it carries on the
  // way it was pulled (sideways for the back button) and fades out.
  const leave = async (way: 'down' | 'right' = 'right'): Promise<void> => {
    if (navExiting.current) return;
    navExiting.current = true;
    const value = way === 'down' ? closeY : backX;
    const end = (way === 'down' ? window.innerHeight : window.innerWidth) * 0.6;
    await fmAnimate(value, end, { duration: 0.26, ease: [0.2, 0.7, 0.3, 1] });
    onBack?.();
  };

  const handleNavTouchStart = (e: React.TouchEvent) => {
    if (!isDetail || navExiting.current) return;
    navSwipeRef.current = {
      startX: e.touches[0].clientX,
      startY: e.touches[0].clientY,
      time: Date.now(),
      axis: null,
      inScroller: startsInSideScroller(e.target, e.currentTarget),
      fromFirstPart: partRef.current === 0,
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
      if (swipesBack && swipe.fromFirstPart && !swipe.inScroller) backX.set(Math.max(0, dx));
      return;
    }
    if (swipe.axis !== 'y' || !swipesBack) return;
    // Down pulls it away; up only gives a little, so the poster feels held.
    closeY.set(dy > 0 ? dy : dy * 0.12);
  };

  const handleNavTouchEnd = async (e: React.TouchEvent) => {
    const swipe = navSwipeRef.current;
    if (!swipe || navExiting.current) return;
    navSwipeRef.current = null;
    if (swipe.axis === 'x') {
      if (!swipesBack || !swipe.fromFirstPart || swipe.inScroller) return;
      const dx = e.changedTouches[0].clientX - swipe.startX;
      const velX = (dx / Math.max(1, Date.now() - swipe.time)) * 1000; // px/s
      if (dx > window.innerWidth * 0.3 || (dx > 30 && velX > 500)) void leave('right');
      else fmAnimate(backX, 0, { type: 'spring', stiffness: 420, damping: 36 });
      return;
    }
    if (swipe.axis !== 'y' || !swipesBack) return;
    const dy = e.changedTouches[0].clientY - swipe.startY;
    const velY = (dy / Math.max(1, Date.now() - swipe.time)) * 1000; // px/s
    if (dy > window.innerHeight * 0.22 || (dy > 30 && velY > 500)) void leave('down');
    else fmAnimate(closeY, 0, { type: 'spring', stiffness: 420, damping: 36 });
  };

  return (
    <motion.div
      className={`${styles.container} ${styles.containerReward}`}
      style={isDetail ? { x: backX, opacity: fade } : undefined}
      onTouchStart={isDetail ? handleNavTouchStart : undefined}
      onTouchMove={isDetail ? handleNavTouchMove : undefined}
      onTouchEnd={isDetail ? handleNavTouchEnd : undefined}
    >
      {isReward && <ConfettiBurst />}
      <motion.div className={styles.navLayer} style={isDetail ? { y: closeY, scale: shrink } : undefined}>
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
