import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { isNewReaderOn, setNewReader } from '../services/boardReader/readBoard';

export interface NewReaderSwitch {
  /** Only an admin is offered it. */
  available: boolean;
  on: boolean;
  toggle: () => void;
}

/** The new reader is on for everyone; an admin can turn it off on this device, to compare. */
export function useNewReaderSwitch(): NewReaderSwitch {
  const { isAdmin } = useAuth();
  const [, redraw] = useState(0);
  const on = isNewReaderOn(isAdmin);
  return { available: isAdmin, on, toggle: () => { setNewReader(!on); redraw((n) => n + 1); } };
}
