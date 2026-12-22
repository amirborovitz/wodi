import { useCallback, useState } from 'react';
import { useAuth } from '../context/AuthContext';

export type DeleteAccountStatus = 'idle' | 'deleting' | 'failed';

export interface DeleteAccount {
  status: DeleteAccountStatus;
  /** Erases everything on the server, then signs out. On success the app falls back to sign-in. */
  run: () => void;
}

export function useDeleteAccount(): DeleteAccount {
  const { deleteAccount } = useAuth();
  const [status, setStatus] = useState<DeleteAccountStatus>('idle');

  const run = useCallback((): void => {
    setStatus('deleting');
    deleteAccount().catch((error: unknown) => {
      console.error('Deleting the account failed:', error);
      setStatus('failed');
    });
  }, [deleteAccount]);

  return { status, run };
}
