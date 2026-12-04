import { lazy, Suspense } from 'react';
import { recoveryStartText, startCheckCode, type RecoveryStart } from './recoveryStart.ts';
import type { PeerStatus } from './recoveryInitiatorTypes.ts';

const QrShow = lazy(() => import('../qr/QrShow.tsx').then((m) => ({ default: m.QrShow })));

/**
 * The locked phone's screen for helpers-here recovery (2026-11-29). One QR,
 * six digits, a count. Nothing to type. The code renews itself inside the
 * two-minute window; the one-time recovery key under it never changes, so a
 * piece already released still lands.
 */
export function RecoveryHelpersHere({
  start,
  peers,
  needed,
  onNewCode,
  onOpenScan,
  scanError,
}: {
  start: RecoveryStart;
  peers: readonly PeerStatus[];
  needed: number;
  onNewCode: () => void;
  onOpenScan: () => void;
  scanError: string | null;
}) {
  const received = peers.filter((p) => p.state === 'received').length;
  return (
    <>
      <p className="mt-2 text-sm text-muted">
        Each helper opens Tapit on their own phone: Settings, "Keychain", "Help someone get back in". They
        pick your name and scan this code.
      </p>
      <Suspense fallback={<div className="mt-3 text-xs text-muted">Drawing the code…</div>}>
        <QrShow text={recoveryStartText(start)} />
      </Suspense>
      <p className="mt-3 text-center text-sm">Their screen should show</p>
      <div className="mt-1 rounded-md bg-ink/[0.04] py-3 text-center font-mono text-3xl tracking-widest">
        {startCheckCode(start)}
      </div>
      <button type="button" onClick={onNewCode} className="mt-2 w-full py-2 text-xs text-muted underline">
        New code
      </button>

      <div className="mt-4 rounded-md border border-ink/10 bg-white px-3 py-3 text-sm">
        {needed === 0
          ? 'Waiting for the first helper.'
          : `${received} of ${needed} helpers' pieces are in.`}
        {peers
          .filter((p) => p.state !== 'received' && p.detail)
          .map((p) => (
            <p key={p.pubkey} className="mt-1 text-xs text-red-700">
              {p.detail}
            </p>
          ))}
      </div>

      <button
        type="button"
        onClick={onOpenScan}
        className="mt-3 min-h-[44px] w-full rounded-md border border-ink/20 bg-white py-2 text-sm font-medium"
      >
        Scan a helper's code
      </button>
      <p className="mt-1 text-[11px] text-muted">
        If a helper's piece does not arrive on its own, they show you a code and you scan it here.
      </p>
      {scanError && (
        <p className="mt-2 text-sm text-red-600" role="alert">
          {scanError}
        </p>
      )}
    </>
  );
}
