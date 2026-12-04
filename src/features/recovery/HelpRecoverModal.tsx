import { lazy, Suspense, useMemo, useState } from 'react';
import type { Attestation } from 'tapit-attest';
import { useWallet } from '../wallet-core/useWallet.ts';
import { peerNamesByPubkey } from '../connections/createHandshake.ts';
import { summarizePublish } from '../transport/publishStatus.ts';
import { buildShareResponseEnvelope } from './createRecoveryRequest.ts';
import {
  heldPiecesByOwner,
  readRecoveryStart,
  startCheckCode,
  startIsFresh,
  type HeldPiece,
  type RecoveryStart,
} from './recoveryStart.ts';

const QrScanModal = lazy(() =>
  import('../qr/QrScanModal.tsx').then((m) => ({ default: m.QrScanModal })),
);
const QrShow = lazy(() => import('../qr/QrShow.tsx').then((m) => ({ default: m.QrShow })));

/**
 * The helper's side of helpers-here recovery (2026-11-29). The helper picks
 * the person from the pieces they hold, scans the locked phone's code with
 * the camera, checks the six digits match, and releases. Nobody types or
 * reads out a wallet ID. In person only, by the operator's choice: a video
 * call can be faked, and a faked call is how a wallet gets taken.
 */
export function HelpRecoverModal({ onClose }: { onClose: () => void }) {
  const { wallet, holdings, sendEnvelope } = useWallet();
  const pieces = useMemo(
    () => (wallet ? heldPiecesByOwner(holdings, wallet.keyHistory) : []),
    [holdings, wallet],
  );
  const names = useMemo(() => peerNamesByPubkey(holdings, wallet?.identity ?? ''), [holdings, wallet]);
  const nameOf = (p: HeldPiece) => names.get(p.ownerId) ?? 'Someone you hold a piece for';

  const [picked, setPicked] = useState<HeldPiece | null>(null);
  const [scanning, setScanning] = useState(false);
  const [start, setStart] = useState<RecoveryStart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [handOver, setHandOver] = useState<Attestation | null>(null);
  const [done, setDone] = useState(false);

  function onScanned(text: string, source: 'camera' | 'paste') {
    setScanning(false);
    setError(null);
    const s = readRecoveryStart(text);
    if (!s) {
      setError('That is not a recovery code. On their phone: "Forgot your passphrase?", then "My helpers are here".');
      return;
    }
    if (source !== 'camera' || !startIsFresh(s)) {
      setError('Scan the code on their screen with the camera, standing together. Codes last two minutes; they can tap "New code".');
      return;
    }
    setStart(s);
  }

  async function release() {
    if (!wallet || !picked || !start) return;
    setBusy(true);
    setError(null);
    try {
      const response = buildShareResponseEnvelope(wallet, picked.share, start.ceremony);
      setHandOver(response);
      setStatus('Sending your piece to their phone…');
      try {
        const summary = summarizePublish(await sendEnvelope(start.ceremony, response));
        setStatus(
          summary.tone === 'ok'
            ? 'Sent. If their phone does not show it, let them scan the code below.'
            : 'It did not send. Let them scan the code below instead.',
        );
      } catch {
        setStatus('It did not send. Let them scan the code below instead.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open your piece.');
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-ink/40 flex items-end sm:items-center justify-center p-4">
      <div className="w-full max-w-md bg-paper rounded-2xl p-5 shadow-xl max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Help someone get back in</h2>
          <button type="button" onClick={onClose} className="text-sm text-muted hover:text-ink">
            Close
          </button>
        </div>

        {!picked && (
          <>
            <p className="mt-2 text-sm text-muted">
              Only with them, in person. Pick who you are helping.
            </p>
            {pieces.length === 0 ? (
              <p className="mt-4 rounded-md border border-ink/10 bg-white px-3 py-3 text-sm">
                You are not holding a recovery piece for anyone yet.
              </p>
            ) : (
              <div className="mt-4 space-y-2">
                {pieces.map((p) => (
                  <button
                    key={p.ownerId}
                    type="button"
                    onClick={() => setPicked(p)}
                    className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-ink/15 bg-white px-3 py-2 text-left text-sm"
                  >
                    <span className="font-medium">{nameOf(p)}</span>
                    <span className="text-xs text-muted">
                      {p.threshold} of {p.totalShares} helpers
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {picked && !start && (
          <>
            <p className="mt-2 text-sm">
              Helping <span className="font-medium">{nameOf(picked)}</span>. On their phone they tap
              "Forgot your passphrase?", then "My helpers are here". Scan the code on their screen.
            </p>
            <button
              type="button"
              onClick={() => setScanning(true)}
              className="mt-4 w-full rounded-md bg-ink py-3 text-sm font-medium text-paper"
            >
              Scan their code
            </button>
            <button type="button" onClick={() => setPicked(null)} className="mt-2 w-full py-2 text-sm text-muted">
              Pick someone else
            </button>
          </>
        )}

        {picked && start && !handOver && (
          <>
            <p className="mt-2 text-sm">Does their screen show these six digits?</p>
            <div className="mt-3 rounded-md bg-ink/[0.04] py-4 text-center font-mono text-3xl tracking-widest">
              {startCheckCode(start)}
            </div>
            <p className="mt-3 text-sm text-muted">
              Only release if it matches and you can see {nameOf(picked)} holding that phone. Your piece alone
              cannot open their wallet; it takes {picked.threshold} helpers.
            </p>
            <button
              type="button"
              onClick={() => void release()}
              disabled={busy}
              className="mt-4 w-full rounded-md bg-ink py-3 text-sm font-medium text-paper disabled:opacity-40"
            >
              {busy ? 'Releasing…' : 'It matches — release my piece'}
            </button>
            <button
              type="button"
              onClick={() => setStart(null)}
              className="mt-2 w-full py-2 text-sm text-muted"
            >
              It does not match — scan again
            </button>
          </>
        )}

        {handOver && !done && (
          <div className="mt-4 rounded-md border border-emerald-200 bg-emerald-50/60 p-3">
            {status && <p className="text-sm">{status}</p>}
            <p className="mt-2 text-xs text-muted">
              On their phone: "Scan a helper's code".
            </p>
            <Suspense fallback={<div className="mt-2 text-xs text-muted">Drawing the code…</div>}>
              <QrShow text={JSON.stringify(handOver)} />
            </Suspense>
            <button
              type="button"
              onClick={() => setDone(true)}
              className="mt-3 w-full rounded-md bg-ink py-2 text-sm font-medium text-paper"
            >
              Done
            </button>
          </div>
        )}

        {done && (
          <p className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-900">
            Your piece is with them. Once enough helpers have done the same, their wallet is back.
          </p>
        )}

        {error && (
          <p className="mt-3 text-sm text-red-600" role="alert">
            {error}
          </p>
        )}

        {scanning && (
          <Suspense fallback={null}>
            <QrScanModal onScanned={onScanned} onClose={() => setScanning(false)} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
