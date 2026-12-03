/**
 * The replay as an MP4 the athlete can post — a 9:16 story: the replay plays, then the poster
 * itself holds on screen, signed wodi.fit.
 *
 * Made on the phone, faster than real time: each frame is painted by the replay's own painter
 * (the same figure, the same lines, the same count-up), drawn onto a canvas, and encoded to
 * H.264 with WebCodecs into an MP4 (mp4-muxer). Where the browser has no H.264 encoder but can
 * record MP4 (MediaRecorder), the frames are recorded as they are drawn instead — real time,
 * same picture. MP4 only: story apps on an iPhone refuse WebM.
 */

import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { createFigurePainter } from '../figure/render';
import { STAGE } from '../figure/skeleton';
import type { ReplayFace } from '../figure/face';
import { REPLAY_TIMING, replayMomentAt } from '../replayScript';
import type { ReplayScript } from '../replayScript';
import { VIDEO, videoFrames, videoMomentAt } from './videoTimeline';

const NS = 'http://www.w3.org/2000/svg';
const W = VIDEO.width, H = VIDEO.height;
/** One hundredth of the card's width — the replay card's own unit (cqw). */
const CQ = W / 100;
const PAD = 6 * CQ;
const STAGE_BOX = { x: PAD, y: 440, width: W - PAD * 2, height: (W - PAD * 2) * STAGE.height / STAGE.width };
const CAPTION_BOTTOM = 1700;
const FOOT_Y = 1810;
const H264 = ['avc1.640028', 'avc1.4d0028', 'avc1.420028'];
const BITRATE = 6_000_000;

export class ReplayVideoUnsupported extends Error {}

const easeOut = (k: number): number => 1 - (1 - k) ** 3;
const clamp01 = (k: number): number => Math.max(0, Math.min(1, k));

/** The app's colour tokens, read once, so the figure's `var(--…)` paint resolves in a picture. */
function tokenResolver(): (markup: string) => string {
  const css = getComputedStyle(document.documentElement);
  const cache = new Map<string, string>();
  const value = (name: string): string => {
    if (!cache.has(name)) cache.set(name, css.getPropertyValue(name).trim());
    return cache.get(name) ?? '';
  };
  return (markup) => markup.replace(/var\((--[\w-]+)\)/g, (whole, name: string) => value(name) || whole);
}

/** The cartoon as a data URL — a picture drawn from markup can't fetch anything. None if it can't be read. */
async function inlineFace(face: ReplayFace | null): Promise<ReplayFace | null> {
  if (!face) return null;
  try {
    const response = await fetch(face.url);
    if (!response.ok) return null;
    const blob = await response.blob();
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return { url, loaded: true };
  } catch {
    return null;
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => img);
}

/** Words onto lines no wider than `width`, at the context's current font. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function spaced(ctx: CanvasRenderingContext2D, em: number, size: number): void {
  // Letter spacing where the canvas has it; plain text where it doesn't.
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${(em * size).toFixed(1)}px`;
}

interface Painted { stage: HTMLImageElement }

/** One frame of the replay card, drawn the way MoveReplay lays it out. */
function drawCard(ctx: CanvasRenderingContext2D, script: ReplayScript, t: number, painted: Painted): void {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string): string => css.getPropertyValue(name).trim();
  const yellow = token('--wodi-yellow'), white = token('--wodi-white'), dim = token('--wodi-dim');
  const moment = replayMomentAt(script, t);

  ctx.fillStyle = token('--wodi-bg');
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // head: the poster's type and title
  let y = 190;
  ctx.font = `500 ${3.4 * CQ}px 'DM Mono', monospace`;
  spaced(ctx, 0.18, 3.4 * CQ);
  ctx.fillStyle = dim;
  ctx.fillText(script.eyebrow.toUpperCase(), PAD, y);
  spaced(ctx, -0.02, 9.5 * CQ);
  if (script.title) {
    ctx.font = `900 ${9.5 * CQ}px 'Barlow Condensed', sans-serif`;
    ctx.fillStyle = white;
    for (const line of wrap(ctx, script.title.toUpperCase(), W - PAD * 2).slice(0, 2)) {
      y += 9.5 * CQ * 0.95;
      ctx.fillText(line, PAD, y);
    }
  }

  // the athlete, under a soft light
  const light = ctx.createRadialGradient(W / 2, STAGE_BOX.y + STAGE_BOX.height * 0.62, 0, W / 2, STAGE_BOX.y + STAGE_BOX.height * 0.62, STAGE_BOX.width * 0.55);
  light.addColorStop(0, 'rgba(242,240,235,0.10)');
  light.addColorStop(1, 'rgba(242,240,235,0)');
  ctx.fillStyle = light;
  ctx.fillRect(0, STAGE_BOX.y - 60, W, STAGE_BOX.height + 120);
  ctx.drawImage(painted.stage, STAGE_BOX.x, STAGE_BOX.y, STAGE_BOX.width, STAGE_BOX.height);

  // caption: the line being performed, or the result counting up
  const hero = script.hero;
  if (hero && t >= hero.at) {
    const k = clamp01((t - hero.at) / REPLAY_TIMING.count);
    const pop = clamp01((t - hero.at) / 0.4);
    const scale = 0.6 + 0.4 * (1 + 2.7 * (pop - 1) ** 3 + 1.7 * (pop - 1) ** 2);
    ctx.save();
    ctx.translate(PAD, CAPTION_BOTTOM);
    ctx.scale(scale, scale);
    ctx.globalAlpha = pop;
    ctx.font = `900 ${22 * CQ}px 'Barlow Condensed', sans-serif`;
    spaced(ctx, -0.02, 22 * CQ);
    ctx.fillStyle = yellow;
    ctx.fillText(hero.countUp(easeOut(k)), 0, 0);
    ctx.font = `500 ${3.4 * CQ}px 'DM Mono', monospace`;
    spaced(ctx, 0.18, 3.4 * CQ);
    ctx.fillStyle = dim;
    ctx.fillText(hero.label.toUpperCase(), 0, -22 * CQ * 0.85 - 1.5 * CQ);
    ctx.restore();
  } else if (moment.beat >= 0) {
    const beat = script.beats[moment.beat];
    const k = easeOut(clamp01((t - beat.at) / 0.2));
    ctx.save();
    ctx.globalAlpha = k;
    ctx.translate(0, (1 - k) * 14 * CQ / 10);
    let bottom = CAPTION_BOTTOM;
    if (beat.detail) {
      ctx.font = `500 ${4.4 * CQ}px 'DM Mono', monospace`;
      spaced(ctx, 0.08, 4.4 * CQ);
      ctx.fillStyle = yellow;
      ctx.fillText(beat.detail.toUpperCase(), PAD, bottom);
      bottom -= 4.4 * CQ + 1.5 * CQ;
    }
    const size = script.lineSize * CQ;
    ctx.font = `900 ${size}px 'Barlow Condensed', sans-serif`;
    spaced(ctx, -0.02, size);
    ctx.fillStyle = white;
    const lines = wrap(ctx, beat.text.toUpperCase(), W - PAD * 2);
    lines.forEach((line, i) => ctx.fillText(line, PAD, bottom - (lines.length - 1 - i) * size * 0.9));
    ctx.restore();
  }

  // foot: one dot a line, and the sign-off
  const done = hero && t >= hero.at ? script.beats.length : moment.beat + 1;
  script.beats.forEach((_, i) => {
    ctx.fillStyle = i < done ? yellow : token('--wodi-line2');
    ctx.beginPath();
    ctx.arc(PAD + CQ + i * 3.6 * CQ, FOOT_Y, CQ, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.font = `900 ${6 * CQ}px 'Barlow Condensed', sans-serif`;
  spaced(ctx, -0.02, 6 * CQ);
  ctx.textBaseline = 'middle';
  const parts: [string, string][] = [['wodi', white], ['.', yellow], ['fit', white]];
  let x = W - PAD - parts.reduce((sum, [text]) => sum + ctx.measureText(text).width, 0);
  for (const [text, colour] of parts) { ctx.fillStyle = colour; ctx.fillText(text, x, FOOT_Y); x += ctx.measureText(text).width; }
}

/** Draws every frame in order, handing each finished canvas on. */
async function drawFrames(script: ReplayScript, poster: ImageBitmap | null, onFrame: (canvas: HTMLCanvasElement, index: number) => Promise<void>): Promise<void> {
  await Promise.all([
    document.fonts.load(`900 100px 'Barlow Condensed'`),
    document.fonts.load(`500 40px 'DM Mono'`),
  ]).catch(() => undefined);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ReplayVideoUnsupported('no 2d canvas');

  // The figure is painted into a real (hidden) SVG — the painter is the screen's own — and each
  // frame is read back as a picture. A holder hides it, never the SVG's own style: the picture
  // is the SVG's markup, so an off-screen position on the SVG moves the athlete off the picture
  // too — the video showed the words over an empty stage.
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('xmlns', NS);
  svg.setAttribute('viewBox', `0 0 ${STAGE.width} ${STAGE.height}`);
  svg.setAttribute('width', String(STAGE_BOX.width));
  svg.setAttribute('height', String(STAGE_BOX.height));
  const group = document.createElementNS(NS, 'g');
  svg.appendChild(group);
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-10000px;top:0;pointer-events:none';
  holder.appendChild(svg);
  document.body.appendChild(holder);
  try {
    const painter = createFigurePainter(group, await inlineFace(script.face), script.character);
    const resolve = tokenResolver();
    const serializer = new XMLSerializer();
    const total = videoFrames(script);
    for (let i = 0; i < total; i++) {
      const at = videoMomentAt(script, i);
      if (at.replay !== null) {
        const moment = replayMomentAt(script, at.replay);
        painter.paint(moment.frame, moment.implement, moment.hands, at.replay);
        const markup = resolve(serializer.serializeToString(svg));
        const stage = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`);
        drawCard(ctx, script, at.replay, { stage });
      }
      if (poster && at.poster > 0) {
        ctx.globalAlpha = at.poster;
        ctx.drawImage(poster, 0, 0, W, H);
        ctx.globalAlpha = 1;
      }
      await onFrame(canvas, i);
    }
  } finally {
    holder.remove();
  }
}

async function encodeWithWebCodecs(script: ReplayScript, poster: ImageBitmap | null): Promise<Blob> {
  let codec: string | null = null;
  for (const candidate of H264) {
    const support = await VideoEncoder.isConfigSupported({ codec: candidate, width: W, height: H, bitrate: BITRATE, framerate: VIDEO.fps });
    if (support.supported) { codec = candidate; break; }
  }
  if (!codec) throw new ReplayVideoUnsupported('no H.264 encoder');

  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H, frameRate: VIDEO.fps }, fastStart: 'in-memory' });
  let failure: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { failure = e; },
  });
  encoder.configure({ codec, width: W, height: H, bitrate: BITRATE, framerate: VIDEO.fps, avc: { format: 'avc' } });

  const step = 1_000_000 / VIDEO.fps;
  await drawFrames(script, poster, async (canvas, i) => {
    if (failure) throw failure;
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * step), duration: Math.round(step) });
    encoder.encode(frame, { keyFrame: i % (VIDEO.fps * 2) === 0 });
    frame.close();
    // Don't run ahead of the encoder: a phone runs out of memory holding a hundred raw frames.
    while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
  });
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}

async function recordInRealTime(script: ReplayScript, poster: ImageBitmap | null): Promise<Blob> {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported('video/mp4')) throw new ReplayVideoUnsupported('no MP4 recorder');
  const chunks: Blob[] = [];
  let recorder: MediaRecorder | null = null;
  let started = 0;
  await drawFrames(script, poster, async (canvas, i) => {
    if (!recorder) {
      recorder = new MediaRecorder(canvas.captureStream(VIDEO.fps), { mimeType: 'video/mp4', videoBitsPerSecond: BITRATE });
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recorder.start();
      started = performance.now();
    }
    // Recording keeps the wall clock: each frame stays up until its own time is reached.
    const due = started + ((i + 1) * 1000) / VIDEO.fps;
    const wait = due - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  });
  const done = new Promise<void>((resolve) => { if (recorder) recorder.onstop = () => resolve(); else resolve(); });
  (recorder as MediaRecorder | null)?.stop();
  await done;
  return new Blob(chunks, { type: 'video/mp4' });
}

/**
 * The replay, then the poster: an MP4 ready for a story. `posterPng` is the shared poster image
 * (already on its 9:16 frame); without it the video ends on the replay's result.
 */
export async function makeReplayVideo(script: ReplayScript, posterPng: Blob | null): Promise<Blob> {
  const poster = posterPng ? await createImageBitmap(posterPng) : null;
  try {
    if ('VideoEncoder' in window) {
      try {
        return await encodeWithWebCodecs(script, poster);
      } catch (error) {
        if (!(error instanceof ReplayVideoUnsupported)) throw error;
      }
    }
    return await recordInRealTime(script, poster);
  } finally {
    poster?.close();
  }
}
