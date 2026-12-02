// What `wodiCartoon` may be asked, and which photo it may draw from — pure, so it is tested
// without the network. Plan: docs/plans/2026-11-30-cartoon-you.md.
//
// The function holds the OpenAI key, so this is the fence: an athlete can only turn THEIR OWN
// photo into a cartoon, with one of the two image models, a few times a day.

/** OpenAI's two current image-editing models. The owner picks one after seeing both. */
export const CARTOON_MODELS: readonly string[] = ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare'];

/** Cartoons per athlete per day (admins aren't limited), and ever. */
export const CARTOONS_PER_DAY = 3;
export const CARTOONS_EVER = 10;

/**
 * The looks an athlete can pick between. General, for any athlete — never written around one
 * person's photo. Always flattering (owner, 2026-11-30: "don't add wrinkles and things people
 * won't like"): a picture people are proud to see on their replay, not a caricature.
 */
export const CARTOON_STYLES: Readonly<Record<string, string>> = {
  /** Simple and bold, like an animated-show character. */
  cartoon: 'a clean, simple cartoon character: bold black outline, flat colours, very little shading, slightly bigger head and eyes',
  /** Closer to the photo, like a comic-book hero portrait. */
  comic: 'a polished comic-book hero portrait: bold black outline, smooth cel shading',
};
export const DEFAULT_STYLE = 'cartoon';

/** The head rides on the replay's drawn body (no shoulders); the app mirrors it to face the move. */
export function cartoonPrompt(style: string): string {
  return [
    `Turn the person in this photo into ${CARTOON_STYLES[style]}, for a fitness app.`,
    'Head and neck only, no shoulders or clothes, nothing else in the picture.',
    'Keep the person clearly recognisable: their face shape, hairstyle and hairline, eye colour and skin tone.',
    'Make them look their best: smooth, clean skin with no wrinkles, lines, bags under the eyes or blemishes',
    '(keep a beard or moustache they really have);',
    'never exaggerate a feature; a friendly, confident, energetic expression.',
    'Golden yellow #F5C200 may appear only as a thin rim light.',
    'Transparent background.',
  ].join(' ');
}

export type CartoonRequestCheck =
  | { ok: true; model: string; style: string; photoPath: string | null }
  | { ok: false; reason: string };

/**
 * Where the app uploads a picture chosen for one replay — a selfie taken now or one from the
 * gallery. The function deletes it once the cartoon is made.
 */
export function chosenPhotoFolder(uid: string): string {
  return `users/${uid}/cartoon-photo/`;
}

/**
 * The model, and the chosen picture to draw from if the athlete picked one for this replay
 * (else their profile photo). A chosen picture must sit in the caller's own folder — never
 * another athlete's file.
 */
export function checkCartoonRequest(data: unknown, uid: string): CartoonRequestCheck {
  const { model, style = DEFAULT_STYLE, photoPath } = (typeof data === 'object' && data !== null ? data : {}) as { model?: unknown; style?: unknown; photoPath?: unknown };
  if (typeof model !== 'string' || !CARTOON_MODELS.includes(model)) return { ok: false, reason: 'model-not-allowed' };
  if (typeof style !== 'string' || !Object.hasOwn(CARTOON_STYLES, style)) return { ok: false, reason: 'style-not-allowed' };
  if (photoPath == null) return { ok: true, model, style, photoPath: null };
  const folder = chosenPhotoFolder(uid);
  if (typeof photoPath !== 'string' || !photoPath.startsWith(folder) || !/^[\w.-]+$/.test(photoPath.slice(folder.length))) {
    return { ok: false, reason: 'photo-not-yours' };
  }
  return { ok: true, model, style, photoPath };
}

/**
 * Where to fetch the athlete's profile photo from, or null. Only the two places a Wodi profile
 * photo lives — Google sign-in, or the app's own Storage — so the function can't be pointed at
 * any other address. A Google photo is asked for at full size instead of the 96px thumbnail.
 */
export function profilePhotoSource(photoUrl: unknown): string | null {
  if (typeof photoUrl !== 'string') return null;
  let url: URL;
  try { url = new URL(photoUrl); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  if (url.hostname === 'firebasestorage.googleapis.com') return url.toString();
  if (url.hostname.endsWith('.googleusercontent.com')) {
    return url.toString().replace(/=s\d+(-c)?$/, '') + '=s1024';
  }
  return null;
}
