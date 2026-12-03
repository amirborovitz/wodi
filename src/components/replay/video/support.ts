/**
 * Whether this browser can make the replay video at all — kept apart from the video maker so
 * the share sheet can ask without loading it (and the MP4 muxer) up front.
 */
export function canMakeReplayVideo(): boolean {
  if (typeof window === 'undefined') return false;
  if ('VideoEncoder' in window) return true;
  return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/mp4');
}
