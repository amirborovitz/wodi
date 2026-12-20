import type React from 'react';
import type { CelebrationData } from '../../../hooks/useCelebrationData';
import type { PosterCustomizationUpdate } from '../../../hooks/usePosterCustomization';

export interface CelebrationFaceProps {
  data: CelebrationData;
  /** Just logged: the poster performs itself once as it opens (the replay). */
  performOnOpen: boolean;
  onBack?: () => void;
  onDone?: () => void;
  onEdit?: () => void;
  onPosterCustomizationChange?: (update: PosterCustomizationUpdate) => void;
  onCorrection?: (reason: string, note: string) => void;
  /** Present when this workout was logged in a Tell Wodi chat — opens that conversation. */
  onViewConversation?: () => void;
  /** Present for a saved workout — asks to delete it (the screen owns the confirm). */
  onDelete?: () => void;
  /** Present when a swipe right from the first part leaves the poster. The screen owns that
   *  gesture, so it is told which part is showing, and the first part holds still under it. */
  onPartChange?: (page: number) => void;
}

export interface CelebrationFace {
  id: string;
  label: string;
  component: React.ComponentType<CelebrationFaceProps>;
}
