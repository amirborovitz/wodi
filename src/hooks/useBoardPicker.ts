import { useRef, useState } from 'react';

const TIP_KEY = 'wodi:camera-tip-seen';

function tipSeen(): boolean {
  try { return localStorage.getItem(TIP_KEY) === '1'; } catch { return false; }
}
function rememberTip(): void {
  try { localStorage.setItem(TIP_KEY, '1'); } catch { /* storage blocked: it may show again */ }
}

export interface BoardPickerState {
  cameraRef: React.RefObject<HTMLInputElement | null>;
  libraryRef: React.RefObject<HTMLInputElement | null>;
  onPicked: (event: React.ChangeEvent<HTMLInputElement>) => void;
  tipOpen: boolean;
  closeTip: () => void;
}

export interface BoardPickerControls {
  openCamera: () => void;
  openLibrary: () => void;
  /** Hand to <BoardPicker>, which must be on the page. */
  picker: BoardPickerState;
}

/**
 * THE way a board photo is taken or picked, on Today and in the chat. Someone new gets one tip
 * before their first camera tap, never again.
 */
export function useBoardPicker(onPhoto: (file: File) => void, isNew: boolean): BoardPickerControls {
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const [tipOpen, setTipOpen] = useState(false);

  return {
    openCamera: () => {
      if (isNew && !tipSeen()) { rememberTip(); setTipOpen(true); }
      else cameraRef.current?.click();
    },
    openLibrary: () => libraryRef.current?.click(),
    picker: {
      cameraRef,
      libraryRef,
      onPicked: (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) onPhoto(file);
      },
      tipOpen,
      closeTip: () => setTipOpen(false),
    },
  };
}
