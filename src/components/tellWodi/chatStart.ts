/** How the chat opens from Today. Neither given: an empty message box. */
export interface ChatStart {
  /** Words already in the message box, for the athlete to change or send. */
  draft?: string;
  /** Start listening straight away. */
  listen?: boolean;
}

/** The message box when no question is open. Someone new is told what to put in it. */
export function restingPlaceholder(isNew: boolean): string {
  return isNew ? 'Type or say your workout…' : 'Message Wodi…';
}
