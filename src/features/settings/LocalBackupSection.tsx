import { Suspense, lazy, useEffect, useState } from 'react';

// Loaded on demand so the Settings chunk stays under its bundle budget.
const TestBackupSection = lazy(() =>
  import('./TestBackupSection.tsx').then((m) => ({ default: m.TestBackupSection })),
);
import type { Wallet } from 'tapit-attest';
import { unwrapKData, type RecoverableEncryptedBlob } from 'tapit-attest';
import type { Prefs } from '../storage/prefsStore.ts';
import { RecoveryWordsView, RECOVERY_WORDS_NOTE } from '../recovery/RecoveryWordsView.tsx';
import { walletStore } from '../storage/walletStore.ts';
import { requestPersistentStorage, type PersistenceState } from '../storage/persistence.ts';

/**
 * LocalBackupSection — two offline fallbacks for the day you cannot get back
 * in. The encrypted file is the wallet itself sealed under your passphrase
 * (protects a lost device, not a forgotten passphrase). The recovery key
 * bypasses the passphrase entirely — 24 numbered words (BIP-39, recoveryWords.ts) you write down once and store
 * somewhere physically safe. Neither key material is persisted in component
 * state beyond the explicit reveal flow.
 */
export function LocalBackupSection({
  wallet,
  ownerId,
  prefs,
  updatePrefs,
  part,
}: {
  wallet: Wallet;
  ownerId: string;
  prefs: Prefs;
  updatePrefs: (next: Partial<Prefs>) => Promise<void>;
  /** Settings shows the backup file and the recovery key as separate items. */
  part: 'file' | 'key';
}) {
  const [showExportForm, setShowExportForm] = useState(false);
  const [passphraseForExport, setPassphraseForExport] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportDone, setExportDone] = useState<string | null>(null);

  const [showKeyForm, setShowKeyForm] = useState(false);
  const [passphraseForKey, setPassphraseForKey] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [revealedKey, setRevealedKey] = useState<Uint8Array | null>(null);

  // Whether the browser agreed to keep this site's storage. Asked once here.
  const [persistence, setPersistence] = useState<PersistenceState | null>(null);
  useEffect(() => {
    let alive = true;
    void requestPersistentStorage().then((s) => alive && setPersistence(s));
    return () => { alive = false; };
  }, []);

  async function onExport(e: React.FormEvent) {
    e.preventDefault();
    setExportBusy(true);
    setExportError(null);
    setExportDone(null);
    try {
      const { downloadEncryptedBackup } = await import('./localExport.ts');
      const { records, pull } = await downloadEncryptedBackup(wallet, ownerId, passphraseForExport);
      setExportDone(
        `Saved the wallet and ${records} other record${records === 1 ? '' : 's'} to your Downloads folder.` +
          (pull.mediaFetched > 0 ? ` ${pull.mediaFetched} attachment(s) were fetched from the cloud first.` : '') +
          (pull.problems.length > 0 ? ` Not included: ${pull.problems.join(' ')}` : ''),
      );
      setPassphraseForExport('');
      setShowExportForm(false);
      // Record that an encrypted-file backup exists so the home-screen nudge
      // retires — this is one of the recovery paths it asks for.
      // The date drives the 30-day backup reminder on the home screen.
      void updatePrefs({ localBackupDownloaded: true, lastFileBackupAt: new Date().toISOString() });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportBusy(false);
    }
  }

  async function onRevealKey(e: React.FormEvent) {
    e.preventDefault();
    setKeyError(null);
    setKeyBusy(true);
    try {
      const stored = await walletStore.load(ownerId);
      if (!stored) {
        throw new Error('No wallet is saved on this device yet. Lock the wallet and unlock it again, then try once more.');
      }
      if (stored.blob.v !== 2) {
        throw new Error(
          'This wallet uses the legacy backup format and has no recovery key. Save once to upgrade.',
        );
      }
      const kData = unwrapKData(stored.blob as RecoverableEncryptedBlob, passphraseForKey);
      setRevealedKey(kData);
      setPassphraseForKey('');
      // Revealing the key IS the act of establishing this recovery path, so
      // the home-screen "set up a way back in" nudge retires.
      if (!prefs.recoveryKeySeen) {
        void updatePrefs({ recoveryKeySeen: true });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'reveal failed';
      const friendly = /wrong passphrase/i.test(message)
        ? 'That passphrase did not unlock the recovery key.'
        : message;
      setKeyError(friendly);
    } finally {
      setKeyBusy(false);
    }
  }

  function hideKey() {
    setRevealedKey(null);
    setShowKeyForm(false);
    setPassphraseForKey('');
    setKeyError(null);
  }

  return (
    <section className="mt-2 rounded-2xl bg-white border border-ink/10 p-5 shadow-sm">
      {part === 'file' && (<>
      <p className="text-xs text-muted">
        One file with the wallet and everything saved with it: messages,
        attachments, notes, circle phrases and request history. It opens on a
        new device with your passphrase or your written-down recovery key. Keep
        it somewhere other than this device.
      </p>
      {!showExportForm ? (
        <button
          type="button"
          onClick={() => setShowExportForm(true)}
          className="mt-2 rounded-md border border-ink/15 px-4 py-2 text-sm font-medium hover:bg-ink/5"
        >
          Download backup file
        </button>
      ) : (
        <form onSubmit={onExport} className="mt-3">
          <label className="block text-sm">
            Confirm your passphrase
            <input
              type="password"
              required
              autoFocus
              value={passphraseForExport}
              onChange={(e) => setPassphraseForExport(e.target.value)}
              className="mt-1 w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
            />
          </label>
          <div className="mt-3 flex gap-2">
            <button
              type="submit"
              disabled={exportBusy || passphraseForExport.length === 0}
              className="flex-1 rounded-md bg-ink py-2 text-paper font-medium disabled:opacity-40"
            >
              {exportBusy ? 'Encrypting…' : 'Download'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowExportForm(false);
                setPassphraseForExport('');
                setExportError(null);
              }}
              className="rounded-md border border-ink/15 px-4 py-2 text-sm"
            >
              Cancel
            </button>
          </div>
          {exportError && (
            <p className="mt-2 text-sm text-red-600" role="alert">
              {exportError}
            </p>
          )}
        </form>
      )}

      {exportDone && (
        <p className="mt-2 text-sm text-green-700" role="status">{exportDone}</p>
      )}

      <div className="mt-5 border-t border-ink/10 pt-4">
        <Suspense fallback={null}>
          <TestBackupSection />
        </Suspense>

        <div className="mt-5 text-xs text-muted" aria-live="polite">
          {persistence === 'granted' && 'This browser has agreed to keep this wallet\'s data until you clear it.'}
          {persistence === 'not-granted' && 'This browser has not promised to keep this wallet\'s data. Download a backup regularly in case it is cleared.'}
          {persistence === 'unsupported' && 'This browser does not say whether it will keep this wallet\'s data. Download a backup regularly.'}
        </div>
      </div>

      </>)}

      {part === 'key' && (
      <div>
        <p className="text-sm text-muted">
          24 words that unlock your wallet without the passphrase.
          Write it down on paper and keep it somewhere physically safe. Anyone
          holding it can open your wallet without the passphrase, on this device
          or from a backup file — treat it like a house key.
        </p>

        {!showKeyForm && !revealedKey && (
          <button
            type="button"
            onClick={() => setShowKeyForm(true)}
            className="mt-3 rounded-md border border-ink/15 px-4 py-2 text-sm font-medium hover:bg-ink/5"
          >
            Show my recovery key
          </button>
        )}

        {showKeyForm && !revealedKey && (
          <form onSubmit={onRevealKey} className="mt-3">
            <div className="rounded-md border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-900">
              The key will appear on screen. Make sure you can write it down
              without anyone looking over your shoulder. Once written, tap Hide
              and store the paper somewhere only you can reach.
            </div>
            <label className="mt-3 block text-sm">
              Confirm your passphrase
              <input
                type="password"
                required
                autoFocus
                value={passphraseForKey}
                onChange={(e) => setPassphraseForKey(e.target.value)}
                className="mt-1 w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
              />
            </label>
            <div className="mt-3 flex gap-2">
              <button
                type="submit"
                disabled={keyBusy || passphraseForKey.length === 0}
                className="flex-1 rounded-md bg-ink py-2 text-paper font-medium disabled:opacity-40"
              >
                {keyBusy ? 'Unwrapping…' : 'Reveal key'}
              </button>
              <button
                type="button"
                onClick={hideKey}
                className="rounded-md border border-ink/15 px-4 py-2 text-sm"
              >
                Cancel
              </button>
            </div>
            {keyError && (
              <p className="mt-2 text-sm text-red-600" role="alert">
                {keyError}
              </p>
            )}
          </form>
        )}

        {revealedKey && (
          <div className="mt-3">
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-3">
              <RecoveryWordsView kData={revealedKey} />
            </div>
            <p className="mt-2 text-xs text-muted">
              {RECOVERY_WORDS_NOTE}
            </p>
            <button
              type="button"
              onClick={hideKey}
              className="mt-3 w-full rounded-md bg-ink py-2 text-paper text-sm font-medium"
            >
              Hide
            </button>
          </div>
        )}
      </div>
      )}
    </section>
  );
}
