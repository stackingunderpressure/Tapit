import { unwrapKData, type RecoverableEncryptedBlob } from 'tapit-attest';
import { walletStore } from '../storage/walletStore.ts';

/**
 * The wallet's backup key (the 24 words), unwrapped with the passphrase the
 * unlocked session already holds, for making the money key in memory. Null
 * when the wallet has no recovery key yet (an older wallet) or it will not
 * open -- then only the identity key can sign, exactly as before.
 */
export async function loadBackupKey(ownerId: string, passphrase: string): Promise<Uint8Array | null> {
  try {
    const stored = await walletStore.load(ownerId);
    if (!stored || stored.blob.v !== 2 || !passphrase) return null;
    return unwrapKData(stored.blob as RecoverableEncryptedBlob, passphrase);
  } catch {
    return null;
  }
}
