/**
 * HandwrittenFace — Slab / Chalk / Flare poster skins.
 *
 * Single workout:   tap card to cycle skins.
 * Multi-part:       swipe left/right between exercises (one card per part),
 *                   tap to cycle skins. Page dots show position.
 */

import React, { useState, useRef, useMemo, useEffect } from 'react';
import { motion, AnimatePresence, useMotionValue, animate as fmAnimate } from 'framer-motion';
import type { CelebrationFaceProps } from '../types';
import { usePosterPrint } from '../../../replay/usePosterPrint';
import type { VibeKey } from './brand';
import { VIBE, VIBE_KEYS } from './brand';
import { buildPosterWod, buildPosterWodPages } from './posterData';
import { PosterDateContext } from './posterDateContext';
import { useFitScale } from './useFitScale';
import { getSkin, guessVibe, resolvePosterVibe } from './skinRegistry';
import { useFavoriteSkin } from '../../../../hooks/useFavoriteSkin';
import { CorrectionSheet } from '../../CorrectionSheet';
import { TextSticker } from './TextSticker';
import { PosterPhotoInset } from './PosterPhotoInset';
import { DeleteActionSheet } from '../../../ui/DeleteActionSheet';
import { ActionMenuSheet, type ActionMenuItem } from '../../../ui/ActionMenuSheet';
import { FeedComposer } from '../../../feed/FeedComposer';
import { SOCIAL_FEED_ON } from '../../../../config/features';
import { PRLift } from '../../PRLift';
import type { PosterPhoto, PosterSkinId, PosterSticker, PosterVibeOffset } from '../../../../types';
import type { PosterPayload } from './posterPayload';
import type { ComposerWod } from '../../../../hooks/useFeedComposer';
import { feedTrainedFrom } from '../../../../services/feed/trained';
import { useAuth } from '../../../../context/AuthContext';
import { usePosterPhotoUpload } from '../../../../hooks/usePosterPhotoUpload';
import { usePosterDate } from '../../../../hooks/usePosterDate';
import { ShareIcon, usePosterShare } from '../../../../hooks/usePosterShare';
import { lockGestureAxis, type GestureAxis } from '../../../../utils/gestureAxis';
import { MoveReplay } from '../../../replay/MoveReplay';
import { ReplayIcon } from '../../../replay/ReplayIcon';
import { usePosterReplay } from '../../../replay/usePosterReplay';
import { MiniMePanel } from '../../../replay/MiniMePanel';
import styles from './index.module.css';

// ─── Bottom bar icons ───────────────────────────────────────────────────────

function StyleIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FeltIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2c1 3-1 4-2 6-1 1.6-1 3 .2 4 .8.7.7-1 .5-2 2 1 3 2.6 3 4.4A4.7 4.7 0 0 1 12 22a4.7 4.7 0 0 1-4.7-4.7c0-3 2.2-4.6 2.5-7 .2 1.4 1 2.2 2 2.6-.7-2 .6-3.4 1.4-4.6C14.4 6 13.6 3.6 12 2z" />
    </svg>
  );
}

function StickerIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 4h11l5 5v11H4z" />
      <path d="M15 4v5h5" />
    </svg>
  );
}

function FlagIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 3v18" />
      <path d="M5 4h11l-2 4 2 4H5" />
    </svg>
  );
}

function PencilIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
    </svg>
  );
}

function ChatIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4h16v12H10l-5 4v-4H4z" />
    </svg>
  );
}

function TrashIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  );
}

function MoreIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.9" />
      <circle cx="12" cy="12" r="1.9" />
      <circle cx="19" cy="12" r="1.9" />
    </svg>
  );
}

function PhotoIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <circle cx="9" cy="10" r="1.9" />
      <path d="M21 15l-5-4-4 3-3-2-6 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FeedIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12h3.5L9 5l4 14 2.5-7H21" />
    </svg>
  );
}

// ─── Text sticker (TEXT tab) ────────────────────────────────────────────────

const STICKER_MAX = 24;
// Default lands center-canvas, clear of both the header/title zone (top) and the
// hero result + FELT stamp + footer strip (bottom of every skin) — the one zone
// that's consistently open across all skins. The athlete drags it from there.
const STICKER_DEFAULT_POS = { x: 50, y: 46 };

// ─── Component ─────────────────────────────────────────────────────────────

export function HandwrittenFace({
  data, performOnOpen, onBack, onDone, onEdit, onPosterCustomizationChange, onCorrection, onViewConversation, onDelete, onPartChange,
}: CelebrationFaceProps): React.JSX.Element {
  const favoriteSkin = useFavoriteSkin();
  // The row's order: last chosen first, taken fresh each time the Style row opens — so the skin
  // just picked (by chip or by tapping the poster) is the first chip. It holds still in between,
  // so a pick never reshuffles the chips under a finger and tapping the poster walks one fixed list.
  const [skinOrder, setSkinOrder]     = useState<PosterSkinId[]>(() => favoriteSkin.order);
  const skins = useMemo(() => skinOrder.map(getSkin), [skinOrder]);
  // A poster shows its own skin; one saved before skins were stamped shows what it always did
  // (getSkin's fallback), never whatever happens to lead the picker today.
  const [skinId, setSkinId]           = useState<PosterSkinId>(() => getSkin(data.posterSkin).id);
  const skinIdx = skins.findIndex((s) => s.id === skinId);
  const [vibe, setVibe]               = useState<VibeKey>(() => resolvePosterVibe(data) ?? guessVibe(data));
  const [vibeConfirmed, setVibeConfirmed] = useState<boolean>(() => resolvePosterVibe(data) != null);
  const [pulse, setPulse]             = useState<number>(0);
  const [showHint, setShowHint]       = useState<boolean>(true);
  const [carouselPage, setCarouselPage] = useState<number>(0);
  const [activePanel, setActivePanel] = useState<'style' | 'felt' | 'sticker' | 'photo' | 'miniMe' | null>(null);
  const [skinScroll, setSkinScroll]   = useState<{ thumbPct: number; offsetPct: number }>({ thumbPct: 100, offsetPct: 0 });
  const [showCorrection, setShowCorrection] = useState<boolean>(false);
  const [showMenu, setShowMenu]       = useState<boolean>(false);
  const [sticker, setSticker]         = useState<PosterSticker | null>(() => data.posterSticker ?? null);
  const [stickerDraft, setStickerDraft] = useState<string>(() => data.posterSticker?.text ?? '');
  const [vibeOffset, setVibeOffset]   = useState<PosterVibeOffset | null>(() => data.posterVibeOffset ?? null);
  const [photo, setPhoto]             = useState<PosterPhoto | null>(() => data.posterPhoto ?? null);
  const [pendingDelete, setPendingDelete] = useState<'text' | 'vibe' | 'photo' | null>(null);
  const [showPost, setShowPost]        = useState<boolean>(false);

  const photoUpload = usePosterPhotoUpload();
  const { user } = useAuth();
  const [postedNotice, setPostedNotice] = useState<string | null>(null);
  // Edited in place on the poster's header; every step persists to workout.sourceDate.
  const posterDate = usePosterDate(data.sourceDate, data.workoutDate, (iso) => {
    onPosterCustomizationChange?.({ sourceDate: iso });
  });
  const displayDate = posterDate.label;

  const carouselViewportRef = useRef<HTMLDivElement>(null);
  const skinChipRowRef    = useRef<HTMLDivElement>(null);
  const shareCardRef      = useRef<HTMLDivElement>(null);
  const carouselX         = useMotionValue(0);
  const dragRef           = useRef<{ x: number; y: number; t: number; axis: GestureAxis | null } | null>(null);

  const isCarousel  = data.isCarousel && (data.carouselPageData?.length ?? 0) > 1;

  // Per-page wods (carousel path). The first slide matches the summary poster
  // shown in home/history thumbnails, followed by the individual workout parts.
  const pageWods = useMemo(
    () => isCarousel ? buildPosterWodPages(data) : null,
    [data, isCarousel],
  );

  // Single-page wod (used when not a carousel, or as a fallback title). On the
  // carousel path it IS the lead page, so the two can't drift.
  const singleWod = useMemo(
    () => pageWods?.[0] ?? buildPosterWod(data),
    [pageWods, data],
  );

  // The page on screen performs itself — by itself once right after logging, then on Replay.
  const replay = usePosterReplay({
    workoutId: data.workoutId,
    wod: isCarousel && pageWods ? pageWods[carouselPage] : singleWod,
    surface: 'poster',
    autoPlay: performOnOpen,
  });
  const replayOverlay = (
    <AnimatePresence>
      {replay.playing && <MoveReplay key={`replay-${replay.run}`} script={replay.playing} onDone={replay.finish} />}
    </AnimatePresence>
  );
  // Just logged: after the replay, the poster comes out of a slot like a print.
  const print = usePosterPrint(performOnOpen, replay.replaying);
  const posterLayerClass = [
    styles.stickerLayer,
    replay.replaying ? styles.stickerLayerReplaying : '',
    print.printing ? styles.stickerLayerPrinting : '',
  ].filter(Boolean).join(' ');
  const printSlot = print.printing ? <div className={styles.printSlot} aria-hidden="true" /> : null;
  // Only the poster's own print counts — a stamp or sticker animating inside it bubbles here too.
  const printEnded = (e: React.AnimationEvent<HTMLDivElement>): void => {
    if (e.target === e.currentTarget) print.done();
  };

  // Slide that holds the PR's part — pages are already in deck order, so it's the page index.
  const prSlideIndex = isCarousel ? data.prCelebration?.pageIndex ?? null : null;

  const Skin = skins[skinIdx].Comp;
  const currentFelt = VIBE[vibe];

  const { containerRef: cardAreaRef, contentRef: cardContentRef, scale: cardScale } =
    useFitScale<HTMLDivElement, HTMLDivElement>([singleWod, skinIdx]);
  const { containerRef: carouselAreaRef, contentRef: carouselContentRef, scale: carouselScale } =
    useFitScale<HTMLDivElement, HTMLDivElement>([pageWods, skinIdx, carouselPage]);
  const cardNeedsFit = cardScale < 0.999;
  const carouselNeedsFit = carouselScale < 0.999;

  // ── Skin controls ──────────────────────────────────────────────────────

  const pickSkin = (id: PosterSkinId): void => {
    setSkinId(id);
    setPulse((p) => p + 1);
    setShowHint(false);
    onPosterCustomizationChange?.({ posterSkin: id });
    favoriteSkin.remember(id);
    // Tapping the poster with the row open keeps its chip in sight.
    requestAnimationFrame(() => {
      skinChipRowRef.current?.querySelector(`[data-skin="${id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    });
  };

  const stepSkin = (direction: 1 | -1): void => {
    pickSkin(skins[(skinIdx + direction + skins.length) % skins.length].id);
  };

  const stepSkinFromTap = (clientX: number, target: HTMLElement | null): void => {
    // The tap that closed the date stepper was spent closing it.
    if (posterDate.takeClosingTap()) return;
    const rect = target?.getBoundingClientRect();
    const midpoint = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    stepSkin(clientX < midpoint ? -1 : 1);
  };

  // ── Text sticker (persists to workout.posterSticker) ───────────────────

  const applySticker = (): void => {
    const text = stickerDraft.trim().slice(0, STICKER_MAX);
    if (!text) return;
    const next: PosterSticker = sticker
      ? { ...sticker, text }
      : { text, ...STICKER_DEFAULT_POS };
    setSticker(next);
    setPulse((p) => p + 1);
    setActivePanel(null);
    onPosterCustomizationChange?.({ posterSticker: next });
  };

  const removeSticker = (): void => {
    setSticker(null);
    setStickerDraft('');
    setPulse((p) => p + 1);
    onPosterCustomizationChange?.({ posterSticker: null });
  };

  // Live position while dragging — persisted only on release to avoid write spam.
  const moveSticker = (pos: { x: number; y: number }): void => {
    setSticker((s) => (s ? { ...s, ...pos } : s));
  };

  const dropSticker = (pos: { x: number; y: number }): void => {
    if (!sticker) return;
    const next = { ...sticker, ...pos };
    setSticker(next);
    onPosterCustomizationChange?.({ posterSticker: next });
  };

  // ── Vibe stamp drag (persists to workout.posterVibeOffset) ─────────────
  // A nudge on top of wherever each skin naturally places the stamp, not a
  // global anchor — see DraggableVibeStamp for why.

  const moveVibe = (next: PosterVibeOffset): void => setVibeOffset(next);

  const dropVibe = (next: PosterVibeOffset): void => {
    setVibeOffset(next);
    onPosterCustomizationChange?.({ posterVibeOffset: next });
  };

  const removeVibe = (): void => {
    setVibeConfirmed(false);
    setVibeOffset(null);
    onPosterCustomizationChange?.({ posterVibe: null, posterVibeOffset: null });
  };

  // ── Poster photo (persists to workout.posterPhoto) ─────────────────────
  // Handled as a sticker, not as media: it lives in the poster tree, so the
  // share capture and every thumbnail pick it up with no extra wiring.

  const choosePhoto = (file: File): void => {
    photoUpload.choose(file, photo, (next) => {
      setPhoto(next);
      setPulse((p) => p + 1);
      onPosterCustomizationChange?.({ posterPhoto: next });
    });
  };

  const removePhoto = (): void => {
    if (photo) photoUpload.discard(photo);
    setPhoto(null);
    setPulse((p) => p + 1);
    onPosterCustomizationChange?.({ posterPhoto: null });
  };

  const movePhoto = (pos: { x: number; y: number }): void => {
    setPhoto((p) => (p ? { ...p, ...pos } : p));
  };

  const dropPhoto = (pos: { x: number; y: number }): void => {
    if (!photo) return;
    const next = { ...photo, ...pos };
    setPhoto(next);
    onPosterCustomizationChange?.({ posterPhoto: next });
  };

  // ── Sticker deletion (long-press any sticker → confirm sheet) ──────────

  const confirmDelete = (): void => {
    if (pendingDelete === 'text') removeSticker();
    if (pendingDelete === 'vibe') removeVibe();
    if (pendingDelete === 'photo') removePhoto();
    setPendingDelete(null);
  };

  // ── Post to feed ───────────────────────────────────────────────────────
  // Publishing is global and irreversible-ish, so it lives in the overflow menu
  // rather than beside Share: a mis-tap next to the most-tapped button would
  // put a poster in front of everyone. The explainer dialog runs in front of the
  // athlete's FIRST post only — after that the sheet row publishes straight away.

  // The exact deck that will be published. Built once and used twice — the post
  // sheet previews THIS, and publish sends THIS — so what the athlete approves
  // and what lands in the feed can never be two different builders.
  //
  // The whole session goes out: posting from the strength page used to publish
  // the strength page alone, so the feed showed a fraction of the day. But the
  // card on screen LEADS the deck — swiping to a part before tapping Post is the
  // athlete saying "this is the bit I'm proud of", and the sticker/photo ride
  // that same card in the editor. Never swiping leaves the metcon in front,
  // since that's where pageWods already starts.
  const postPayload = useMemo((): PosterPayload => {
    const pages = pageWods ?? [singleWod];
    const lead = pageWods ? carouselPage : 0;
    const posted = [pages[lead], ...pages.filter((_, i) => i !== lead)];
    return {
      wods: displayDate ? posted.map((w) => ({ ...w, date: displayDate })) : posted,
      skin: skins[skinIdx].id,
      vibe: vibeConfirmed ? vibe : null,
      ...(vibeOffset ? { vibeOffset } : {}),
      ...(sticker ? { sticker } : {}),
      ...(photo ? { photo } : {}),
    };
  }, [pageWods, singleWod, carouselPage, displayDate, skinIdx, vibeConfirmed, vibe, vibeOffset, sticker, photo]);

  // What the Share shortcut hands the composer. The poster is the one on screen
  // — unsaved skin, vibe and date edits included — and the trained time comes
  // from the date pill beside it, so correcting "actually that was yesterday"
  // corrects the post too.
  const composerWod = useMemo((): ComposerWod => ({
    payload: postPayload,
    trained: feedTrainedFrom({ date: data.workoutDate, sourceDate: posterDate.editor.iso }),
    isPR: data.prCelebration != null,
  }), [postPayload, data.workoutDate, data.prCelebration, posterDate.editor.iso]);

  // ── Share (destination sheet, then a prepared image — see usePosterShare) ───

  const shareTitle = (): string => {
    const shareWod = isCarousel && pageWods ? pageWods[carouselPage] : singleWod;
    return shareWod.title ?? shareWod.type;
  };

  const share = usePosterShare(shareTitle);
  const openShare = (): void => share.open(shareCardRef.current, replay.script);

  // ── Bottom bar panel ───────────────────────────────────────────────────

  const measureSkinScroll = (): void => {
    const el = skinChipRowRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const thumbPct = Math.min(100, (clientWidth / scrollWidth) * 100);
    const maxScroll = scrollWidth - clientWidth;
    const offsetPct = maxScroll > 0 ? (scrollLeft / maxScroll) * (100 - thumbPct) : 0;
    setSkinScroll({ thumbPct, offsetPct });
  };

  useEffect(() => {
    if (activePanel === 'style') measureSkinScroll();
  }, [activePanel]);

  useEffect(() => {
    if (!postedNotice) return;
    const timer = setTimeout(() => setPostedNotice(null), 2600);
    return () => clearTimeout(timer);
  }, [postedNotice]);

  const toggleStylePanel = (): void => {
    if (activePanel !== 'style') setSkinOrder(favoriteSkin.order);
    setActivePanel((p) => (p === 'style' ? null : 'style'));
  };
  const toggleFeltPanel = (): void => setActivePanel((p) => (p === 'felt' ? null : 'felt'));
  const toggleStickerPanel = (): void => setActivePanel((p) => (p === 'sticker' ? null : 'sticker'));
  const togglePhotoPanel = (): void => setActivePanel((p) => (p === 'photo' ? null : 'photo'));
  // Mini-me plays; on their own poster it also opens who does it and how it ends.
  const openMiniMe = (): void => {
    if (data.isOwnWorkout) setActivePanel((p) => (p === 'miniMe' ? null : 'miniMe'));
    if (activePanel !== 'miniMe') replay.play();
  };
  const toggleVibe = (nextVibe: VibeKey): void => {
    if (vibeConfirmed && nextVibe === vibe) {
      setVibeConfirmed(false);
      onPosterCustomizationChange?.({ posterVibe: null });
      return;
    }

    setVibe(nextVibe);
    setVibeConfirmed(true);
    onPosterCustomizationChange?.({ posterVibe: nextVibe });
  };

  // ── Carousel swipe ─────────────────────────────────────────────────────

  const snapToPage = (page: number): void => {
    const w = carouselViewportRef.current?.offsetWidth ?? 390;
    setCarouselPage(page);
    onPartChange?.(page);
    void fmAnimate(carouselX, -page * w, { type: 'spring', stiffness: 380, damping: 36 });
  };

  const handleTouchStart = (e: React.TouchEvent): void => {
    dragRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), axis: null };
  };

  const handleTouchMove = (e: React.TouchEvent): void => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx  = e.touches[0].clientX - drag.x;
    drag.axis ??= lockGestureAxis(dx, e.touches[0].clientY - drag.y);
    // An up/down swipe belongs to the workout pager — the deck stays put.
    if (drag.axis !== 'x') return;
    const n   = pageWods?.length ?? 1;
    const w   = carouselViewportRef.current?.offsetWidth ?? 390;
    const raw = -carouselPage * w + dx;
    const clamped = Math.max(-(n - 1) * w, Math.min(0, raw));
    // Right from the first part, the swipe leaves the poster: the screen moves, not the deck.
    if (onPartChange && raw > 0) { carouselX.set(0); return; }
    carouselX.set(clamped + (raw - clamped) * 0.12);
  };

  const handleTouchEnd = (e: React.TouchEvent): void => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx  = e.changedTouches[0].clientX - drag.x;
    const dt  = Math.max(1, Date.now() - drag.t);
    const vel = (dx / dt) * 1000;
    dragRef.current = null;
    if (drag.axis === 'y') return;

    // A touch that never moved = tap ON THE POSTER: left half previous style, right half next
    // style. The empty deck around it is swipe-only — a tap there changes nothing.
    if (drag.axis === null) {
      const poster = shareCardRef.current;
      if (poster?.contains(e.target as Node)) stepSkinFromTap(e.changedTouches[0].clientX, poster);
      return;
    }

    const n = pageWods?.length ?? 1;
    if ((dx < -40 || vel < -300) && carouselPage < n - 1) snapToPage(carouselPage + 1);
    else if ((dx > 40 || vel > 300) && carouselPage > 0)  snapToPage(carouselPage - 1);
    else snapToPage(carouselPage);
  };

  // ─── Shared bottom bar ────────────────────────────────────────────────

  const bottomBar = (
    <div className={styles.bottomBar}>
      <AnimatePresence initial={false}>
        {activePanel === 'style' && (
          <motion.div key="style-panel" className={styles.panel}
            initial={{ opacity: 0, y: 10, height: 0 }} animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: 10, height: 0 }} transition={{ duration: 0.2, ease: [0.2, 0.7, 0.3, 1] }}>
            <div ref={skinChipRowRef} className={styles.skinChipRow} onScroll={measureSkinScroll}>
              {skins.map((s, i) => (
                <button key={s.id} data-skin={s.id} className={`${styles.skinChip} ${i === skinIdx ? styles.skinChipActive : ''}`}
                  onClick={(e) => { e.stopPropagation(); pickSkin(s.id); }}>
                  {s.name}
                </button>
              ))}
            </div>
            {skinScroll.thumbPct < 100 && (
              <div className={styles.scrollTrack}>
                <div className={styles.scrollThumb} style={{ width: `${skinScroll.thumbPct}%`, transform: `translateX(${skinScroll.offsetPct}%)` }} />
              </div>
            )}
          </motion.div>
        )}
        {activePanel === 'felt' && (
          <motion.div key="felt-panel" className={styles.panel}
            initial={{ opacity: 0, y: 10, height: 0 }} animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: 10, height: 0 }} transition={{ duration: 0.2, ease: [0.2, 0.7, 0.3, 1] }}>
            <div className={styles.feltChipRow}>
              {VIBE_KEYS.map((k) => (
                <button key={k} className={`${styles.feltChip} ${vibeConfirmed && k === vibe ? styles.feltChipActive : ''}`}
                  style={vibeConfirmed && k === vibe ? { background: VIBE[k].color } : undefined}
                  onClick={(e) => { e.stopPropagation(); toggleVibe(k); }}>
                  {VIBE[k].label}
                </button>
              ))}
            </div>
          </motion.div>
        )}
        {activePanel === 'sticker' && (
          <motion.div key="sticker-panel" className={styles.panel}
            initial={{ opacity: 0, y: 10, height: 0 }} animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: 10, height: 0 }} transition={{ duration: 0.2, ease: [0.2, 0.7, 0.3, 1] }}>
            <div className={styles.stickerRow}>
              <input
                type="text"
                className={styles.stickerInput}
                value={stickerDraft}
                maxLength={STICKER_MAX}
                placeholder="e.g. legs are jelly"
                onChange={(e) => setStickerDraft(e.target.value.slice(0, STICKER_MAX))}
                onClick={(e) => e.stopPropagation()}
                aria-label="Poster note text"
              />
              <button className={styles.stickerSetBtn} disabled={!stickerDraft.trim()}
                onClick={(e) => { e.stopPropagation(); applySticker(); }}>
                {sticker ? 'Update' : 'Add'}
              </button>
            </div>
            <div className={styles.stickerMetaRow}>
              <span className={styles.stickerMeta}>{stickerDraft.length}/{STICKER_MAX} · drag it anywhere on the poster</span>
              {sticker && (
                <button className={styles.stickerRemoveBtn}
                  onClick={(e) => { e.stopPropagation(); removeSticker(); }}>
                  Remove
                </button>
              )}
            </div>
          </motion.div>
        )}
        {activePanel === 'miniMe' && (
          <motion.div key="mini-me-panel" className={styles.panel}
            initial={{ opacity: 0, y: 10, height: 0 }} animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: 10, height: 0 }} transition={{ duration: 0.2, ease: [0.2, 0.7, 0.3, 1] }}>
            <MiniMePanel onPlay={replay.play} />
          </motion.div>
        )}
        {activePanel === 'photo' && (
          <motion.div key="photo-panel" className={styles.panel}
            initial={{ opacity: 0, y: 10, height: 0 }} animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: 10, height: 0 }} transition={{ duration: 0.2, ease: [0.2, 0.7, 0.3, 1] }}>
            <div className={styles.stickerRow}>
              <label className={styles.photoPickBtn}>
                {photoUpload.busy ? 'Adding…' : photo ? 'Replace photo' : 'Add photo'}
                <input
                  type="file"
                  accept="image/*"
                  className={styles.photoInput}
                  disabled={photoUpload.busy}
                  onClick={(e) => { e.stopPropagation(); (e.target as HTMLInputElement).value = ''; }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) choosePhoto(file);
                  }}
                />
              </label>
              {photo && (
                <button className={styles.photoRemoveBtn}
                  disabled={photoUpload.busy}
                  onClick={(e) => { e.stopPropagation(); removePhoto(); }}>
                  Remove
                </button>
              )}
            </div>
            <div className={styles.stickerMetaRow}>
              <span className={styles.stickerMeta}>
                {photoUpload.error ?? 'Drag it anywhere on the poster'}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className={styles.tabRow}>
        <button className={`${styles.tabBtn} ${activePanel === 'style' ? styles.tabBtnActive : ''}`}
          onClick={toggleStylePanel} aria-pressed={activePanel === 'style'} aria-label="Change poster style">
          <StyleIcon />
          <span className={styles.tabLabel}>Style</span>
        </button>
        <button className={`${styles.tabBtn} ${activePanel === 'felt' ? styles.tabBtnActive : ''}`}
          onClick={toggleFeltPanel} aria-pressed={activePanel === 'felt'} aria-label="Change how it felt">
          <FeltIcon />
          <span className={styles.tabLabel}>Felt</span>
        </button>
        <button className={`${styles.tabBtn} ${activePanel === 'sticker' ? styles.tabBtnActive : ''}`}
          onClick={toggleStickerPanel} aria-pressed={activePanel === 'sticker'} aria-label="Add a note to the poster">
          <StickerIcon />
          <span className={styles.tabLabel}>Text</span>
        </button>
        <button className={`${styles.tabBtn} ${activePanel === 'photo' ? styles.tabBtnActive : ''}`}
          onClick={togglePhotoPanel} aria-pressed={activePanel === 'photo'} aria-label="Add a photo to the poster">
          <PhotoIcon />
          <span className={styles.tabLabel}>Photo</span>
        </button>
        {replay.script && (
          <button className={`${styles.tabBtn} ${activePanel === 'miniMe' ? styles.tabBtnActive : ''}`}
            onClick={openMiniMe} aria-pressed={data.isOwnWorkout ? activePanel === 'miniMe' : undefined}
            aria-label={data.isOwnWorkout ? 'Your Mini-me: play it, pick who and how it ends' : 'Play the Mini-me'}>
            <ReplayIcon />
            <span className={styles.tabLabel}>Mini-me</span>
          </button>
        )}
        <button className={styles.shareBtn}
          onClick={openShare} aria-label="Share poster" aria-haspopup="menu">
          <ShareIcon />
          <span>Share</span>
        </button>
      </div>

      {showCorrection && onCorrection && (
        <CorrectionSheet onSubmit={onCorrection} onClose={() => setShowCorrection(false)} />
      )}
    </div>
  );

  // ─── Story background (behind nav / card / bottom bar) ────────────────

  const storyBg = (
    <div className={styles.storyBg} aria-hidden="true">
      <div className={styles.storyBgBase} />
      <div
        className={styles.storyBgGlow}
        style={{ background: `radial-gradient(78% 48% at 22% 16%, rgba(120, 150, 190, 0.26) 0%, transparent 60%), radial-gradient(72% 50% at 86% 90%, ${currentFelt.color}2a 0%, transparent 60%)` }}
      />
      <div className={styles.storyBgNoise} />
      <div className={styles.storyBgScrim} />
    </div>
  );

  // ─── Share sheet ("Share", bottom bar) ────────────────────────────────
  // Wodi's own feed is the first destination, not one buried behind a "⋯": the
  // proudest screen in the app should not spend its loudest button exporting to
  // someone else's. The sheet itself, not obscurity, is what stops a mis-tap —
  // and the post sheet behind this row is the confirmation, so there is no
  // dialog in front of it. A test log is excluded from every count, so it has
  // no business in a public feed.

  const canPostToFeed = SOCIAL_FEED_ON && Boolean(user) && !data.isTest;

  // Labels stay fixed and the header carries the capture state: the sheet keys rows
  // by label, so a label that changes with state would collide across rows.
  const shareItems: ActionMenuItem[] = [
    ...(canPostToFeed
      // A photo failure from an earlier attempt has no business greeting the
      // next one, so the sheet always opens on a clean error slate.
      ? [{ label: "Post to Wodi feed…", icon: <FeedIcon />, onClick: () => setShowPost(true) }]
      : []),
    ...share.items,
  ];

  const shareSheet = (
    <ActionMenuSheet
      title={share.title}
      items={shareItems}
      onClose={share.close}
    />
  );

  // ─── Overflow menu ("⋯", top right) ───────────────────────────────────
  // Everything that isn't the poster's look. The style/felt/text/photo tabs stay on the bottom
  // bar (and the date on the poster itself) because those ARE the poster; these are "this log is
  // wrong" — one fixable by the athlete, one only reportable.

  const menuItems: ActionMenuItem[] = [
    ...(onEdit ? [{ label: 'Edit workout', icon: <PencilIcon />, onClick: onEdit }] : []),
    // Where this log came from — provenance, not the poster's look, so it lives here, not the bar.
    ...(onViewConversation ? [{ label: 'View conversation', icon: <ChatIcon />, onClick: onViewConversation }] : []),
    ...(onCorrection && data.workoutId
      ? [{ label: 'AI got it wrong?', icon: <FlagIcon />, quiet: true, onClick: () => setShowCorrection(true) }]
      : []),
    // Last, so the most-tapped rows stay away from it; it opens a confirm, never deletes straight away.
    ...(onDelete ? [{ label: 'Delete workout', icon: <TrashIcon />, onClick: onDelete }] : []),
  ];

  const navRight = menuItems.length > 0 ? (
    <button className={styles.navMore} onClick={() => setShowMenu(true)} aria-label="More options" aria-haspopup="menu">
      <MoreIcon />
    </button>
  ) : (
    <div className={styles.navSpacer} />
  );

  const menuSheet = (
    <ActionMenuSheet
      title={showMenu ? (singleWod.title ?? singleWod.type) : null}
      items={menuItems}
      onClose={() => setShowMenu(false)}
    />
  );

  // ─── Feed overlays (shared by both render paths) ──────────────────────

  const feedOverlays = (
    <>
      {/* The same composer the feed's "+" opens, arriving with this workout
          already attached — Share is a shortcut into it, not a second way to
          post. That is what retired the old "also post to feed" toggle. */}
      <FeedComposer
        open={showPost}
        initialWod={composerWod}
        onClose={() => setShowPost(false)}
        onPosted={() => { setShowPost(false); setPostedNotice('Posted · live for 24 hours'); }}
      />
      {postedNotice && (
        <div className={styles.feedNotice} role="status">{postedNotice}</div>
      )}
    </>
  );

  // ─────────────────────────────────────────────────────────────────────
  // RENDER — CAROUSEL PATH
  // ─────────────────────────────────────────────────────────────────────

  if (isCarousel && pageWods) {
    const shownPageWods = displayDate ? pageWods.map((w) => ({ ...w, date: displayDate })) : pageWods;

    return (
      <div className={styles.root} onPointerDownCapture={posterDate.onScreenPointerDown}>
        {storyBg}
        <div className={styles.nav}>
          {/* No title here: the poster right below says it — the bar is Back, the dots and the menu. */}
          <button className={styles.navBack} onClick={onBack ?? onDone} aria-label="Back">←</button>
          {navRight}
        </div>

        {/* Page dots */}
        <div className={styles.carouselDots}>
          {pageWods.map((_, i) => (
            <button key={i}
              className={`${styles.carouselDot} ${i === carouselPage ? styles.carouselDotActive : ''}`}
              onClick={() => snapToPage(i)}
              aria-label={i === 0 ? 'Summary' : `Part ${i}`}
            />
          ))}
        </div>

        {/* Swipeable card deck */}
        <div
          ref={(el) => { carouselViewportRef.current = el; carouselAreaRef.current = el; }}
          className={`${styles.carouselViewport} ${activePanel ? styles.carouselViewportPanelOpen : ''}`}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <motion.div className={styles.carouselSlider} style={{ x: carouselX }}>
            {shownPageWods.map((pageWod, i) => (
              <div
                key={i}
                className={[
                  styles.carouselSlide,
                  activePanel ? styles.carouselSlidePanelOpen : '',
                  i === carouselPage && carouselNeedsFit ? styles.carouselSlideFitTop : '',
                ].filter(Boolean).join(' ')}
              >
                <div
                  key={`${pulse}-${i}`}
                  ref={i === carouselPage ? carouselContentRef : undefined}
                  className={[
                    i === carouselPage && carouselNeedsFit ? styles.cardWrapperFitTop : '',
                    pulse > 0 ? styles.styleFlip : '',
                  ].filter(Boolean).join(' ') || undefined}
                  style={{
                    position: 'relative',
                    width: '100%',
                    transformOrigin: 'center top',
                    transform: i === carouselPage ? `scale(${carouselScale})` : undefined,
                  }}
                >
                  {i === carouselPage && printSlot}
                  <div
                    ref={i === carouselPage ? shareCardRef : undefined}
                    className={i === carouselPage ? posterLayerClass : styles.stickerLayer}
                    onAnimationEnd={i === carouselPage ? printEnded : undefined}
                  >
                    <PosterDateContext.Provider value={i === carouselPage ? posterDate.editor : null}>
                      <Skin
                        wod={pageWod}
                        vibe={vibeConfirmed ? vibe : null}
                        vibeOffset={vibeOffset}
                        onVibeMove={i === carouselPage ? moveVibe : undefined}
                        onVibeDrop={i === carouselPage ? dropVibe : undefined}
                        onVibeLongPress={i === carouselPage ? () => setPendingDelete('vibe') : undefined}
                      />
                    </PosterDateContext.Provider>
                    {sticker && i === carouselPage && (
                      <TextSticker sticker={sticker} onMove={moveSticker} onDrop={dropSticker} onLongPress={() => setPendingDelete('text')} />
                    )}
                    {photo && i === carouselPage && (
                      <PosterPhotoInset photo={photo} onMove={movePhoto} onDrop={dropPhoto} onLongPress={() => setPendingDelete('photo')} />
                    )}
                  </div>
                  {i === carouselPage && replayOverlay}
                </div>
              </div>
            ))}
          </motion.div>
        </div>

        {bottomBar}

        {data.prCelebration && (
          <PRLift
            pr={data.prCelebration}
            onNavigate={
              prSlideIndex != null && prSlideIndex !== carouselPage
                ? () => snapToPage(prSlideIndex)
                : undefined
            }
          />
        )}

        {menuSheet}
        {shareSheet}

        <DeleteActionSheet
          title={pendingDelete === 'text' ? 'Remove this note?' : pendingDelete === 'vibe' ? 'Remove the felt stamp?' : pendingDelete === 'photo' ? 'Remove this photo?' : null}
          deleteLabel="Remove"
          onDelete={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />

        {feedOverlays}
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────
  // RENDER — SINGLE CARD PATH
  // ─────────────────────────────────────────────────────────────────────

  const shownWod = displayDate ? { ...singleWod, date: displayDate } : singleWod;

  return (
    <div className={styles.root} onPointerDownCapture={posterDate.onScreenPointerDown}>
      {storyBg}
      <div className={styles.nav}>
        <button className={styles.navBack} onClick={onBack ?? onDone} aria-label="Back">←</button>
        {navRight}
      </div>

      <div
        ref={cardAreaRef}
        className={[
          styles.cardArea,
          activePanel ? styles.cardAreaPanelOpen : '',
          cardNeedsFit ? styles.cardAreaFitTop : '',
        ].filter(Boolean).join(' ')}
      >
        <div
          key={pulse}
          ref={cardContentRef}
          className={[
            styles.cardWrapper,
            cardNeedsFit ? styles.cardWrapperFitTop : '',
            pulse > 0 ? styles.styleFlip : '',
          ].filter(Boolean).join(' ')}
          style={{ transform: `scale(${cardScale})` }}
        >
          {printSlot}
          {/* Only the poster itself flips the style — not the empty space around it. */}
          <div
            ref={shareCardRef}
            className={posterLayerClass}
            onAnimationEnd={printEnded}
            onClick={(e) => stepSkinFromTap(e.clientX, e.currentTarget)}
            role="button"
            aria-label="Tap left for previous style, right for next style"
          >
            <PosterDateContext.Provider value={posterDate.editor}>
              <Skin
                wod={shownWod}
                vibe={vibeConfirmed ? vibe : null}
                vibeOffset={vibeOffset}
                onVibeMove={moveVibe}
                onVibeDrop={dropVibe}
                onVibeLongPress={() => setPendingDelete('vibe')}
              />
            </PosterDateContext.Provider>
            {sticker && (
              <TextSticker sticker={sticker} onMove={moveSticker} onDrop={dropSticker} onLongPress={() => setPendingDelete('text')} />
            )}
            {photo && (
              <PosterPhotoInset photo={photo} onMove={movePhoto} onDrop={dropPhoto} onLongPress={() => setPendingDelete('photo')} />
            )}
          </div>
          {replayOverlay}
        </div>
        {showHint &&<div className={styles.tapHint}>Tap left/right to change style</div>}
      </div>

      {bottomBar}

      {data.prCelebration && <PRLift pr={data.prCelebration} />}

      {menuSheet}
      {shareSheet}

      <DeleteActionSheet
        title={pendingDelete === 'text' ? 'Remove this note?' : pendingDelete === 'vibe' ? 'Remove the felt stamp?' : pendingDelete === 'photo' ? 'Remove this photo?' : null}
        deleteLabel="Remove"
        onDelete={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      {feedOverlays}
    </div>
  );
}
