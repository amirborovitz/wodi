import { useRef, useState } from 'react';
import type { ActionMenuItem } from '../components/ui/ActionMenuSheet';
import { WODI_PLUGIN_URL } from '../utils/wodiPlugin';
import { captureBlob, downloadBlob, isNativeShareSupported, shareImage } from '../utils/shareUtils';
import type { SharedFileType } from '../utils/shareUtils';
import { track } from '../services/analytics';
import type { ReplayScript } from '../components/replay/replayScript';
import { canMakeReplayVideo } from '../components/replay/video/support';

type Prep = 'preparing' | 'ready' | 'failed';

export interface PosterShare {
  /** The share sheet's title while it's open ("Preparing image…"); null when it's closed. */
  title: string | null;
  /**
   * Open the sheet and start turning this poster into an image — and, when it has a replay,
   * into a video: the replay, then the poster.
   */
  open: (poster: HTMLElement | null, replay?: ReplayScript | null) => void;
  close: () => void;
  /** "Share image…" where the browser can share files, and "Save image"; the same for the video. */
  items: ActionMenuItem[];
}

/**
 * Sharing a poster — the one way it's done, on the poster screen and in the chat alike.
 *
 * Capture cannot sit between the tap and `navigator.share`: html2canvas takes long enough that
 * Safari drops the transient activation and refuses the share, which is why the old one-tap
 * version fell through to a download on iOS. Opening the sheet starts the capture; the tap that
 * shares is a fresh gesture on a file that is already in hand. The video is made the same way,
 * after the image (it ends on it), and takes a few seconds more.
 */
export function usePosterShare(name: () => string): PosterShare {
  const [isOpen, setIsOpen] = useState(false);
  const [image, setImage] = useState<Prep>('preparing');
  const [video, setVideo] = useState<Prep | null>(null);
  const imageRef = useRef<Blob | null>(null);
  const videoRef = useRef<Blob | null>(null);
  // A sheet opened again starts over; a video still being made for the last one is dropped.
  const runRef = useRef(0);

  const open = (poster: HTMLElement | null, replay?: ReplayScript | null): void => {
    if (!poster) return;
    const run = ++runRef.current;
    imageRef.current = null;
    videoRef.current = null;
    setImage('preparing');
    const makeVideo = !!replay && canMakeReplayVideo();
    setVideo(makeVideo ? 'preparing' : null);
    setIsOpen(true);

    void captureBlob(poster)
      .then((blob) => { if (run === runRef.current) { imageRef.current = blob; setImage('ready'); } return blob; })
      .catch((err) => { console.error('Failed to render poster:', err); if (run === runRef.current) setImage('failed'); return null; })
      .then(async (posterPng) => {
        if (!makeVideo || !replay || run !== runRef.current) return;
        try {
          const { makeReplayVideo } = await import('../components/replay/video/replayVideo');
          const blob = await makeReplayVideo(replay, posterPng);
          if (run === runRef.current) { videoRef.current = blob; setVideo('ready'); }
        } catch (err) {
          console.error('Failed to make the replay video:', err);
          if (run === runRef.current) setVideo('failed');
        }
      });
  };

  const send = (blob: Blob | null, type: SharedFileType, poster: 'workout' | 'replay_video'): void => {
    if (!blob) return;
    const ext = type === 'video/mp4' ? 'mp4' : 'png';
    void shareImage(blob, name(), 'Every WOD has a story. Try Wodi in ChatGPT → ' + WODI_PLUGIN_URL, type).then((outcome) => {
      // Only a sheet that could never open falls back to the file; one the athlete already
      // had in hand never turns into a download (see ShareOutcome).
      if (outcome === 'unavailable') downloadBlob(blob, `${name()}.${ext}`);
      if (outcome !== 'dismissed') track('poster_shared', { poster, method: outcome === 'shared' ? 'share_sheet' : 'download' });
    });
  };

  const save = (blob: Blob | null, ext: 'png' | 'mp4', poster: 'workout' | 'replay_video'): void => {
    if (!blob) return;
    downloadBlob(blob, `${name()}.${ext}`);
    track('poster_shared', { poster, method: 'download' });
  };

  const videoItems: ActionMenuItem[] = video === null ? [] : [
    ...(isNativeShareSupported('video/mp4')
      ? [{
          label: video === 'preparing' ? 'Making video…' : video === 'failed' ? 'Video didn’t work' : 'Share video…',
          icon: <VideoIcon />,
          onClick: () => send(videoRef.current, 'video/mp4', 'replay_video'),
          disabled: video !== 'ready',
        }]
      : []),
    { label: 'Save video', icon: <DownloadIcon />, onClick: () => save(videoRef.current, 'mp4', 'replay_video'), disabled: video !== 'ready' },
  ];

  return {
    title: !isOpen ? null
      : image === 'failed' ? "Couldn't render this poster"
      : image === 'preparing' ? 'Preparing image…'
      : 'Share this poster',
    open,
    close: () => setIsOpen(false),
    items: [
      ...(isNativeShareSupported()
        ? [{ label: 'Share image…', icon: <ShareIcon />, onClick: () => send(imageRef.current, 'image/png', 'workout'), disabled: image !== 'ready' }]
        : []),
      { label: 'Save image', icon: <DownloadIcon />, onClick: () => save(imageRef.current, 'png', 'workout'), disabled: image !== 'ready' },
      ...videoItems,
    ],
  };
}

export function ShareIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <polyline points="16 6 12 2 8 6" />
      <line x1="12" y1="2" x2="12" y2="15" />
    </svg>
  );
}

function VideoIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="6" width="14" height="12" rx="2" />
      <path d="M16 10l6-3v10l-6-3z" />
    </svg>
  );
}

function DownloadIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}
