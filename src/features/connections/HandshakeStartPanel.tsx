import { useState } from 'react';
import { QrShow } from '../qr/QrShow.tsx';
import { eyebrow, primaryBtn } from './handshakeStyles.ts';

/**
 * In person, step 1: show the code (fix list item 8, 2026-11-29). The QR is
 * the identity plus a fresh code that changes every minute; "Copy my code"
 * copies the bare identity, which can only make an online connection.
 * Moved out of HandshakeModal to keep it under the 800-line limit.
 */
export function HandshakeStartPanel({
  identityText,
  startText,
  onScanCamera,
  onScanPaste,
  onNotHere,
}: {
  identityText: string | null;
  startText: string | null;
  onScanCamera: () => void;
  onScanPaste: () => void;
  onNotHere: () => void;
}) {
  const [identityCopied, setIdentityCopied] = useState(false);
  return (
      <div className="mt-3">
        <div className={`${eyebrow}`}>In person · Step 1 of 3</div>
        <h3 className="mt-1 text-lg font-semibold">Show them this code</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>The other person opens their wallet and scans this code.</li>
          <li>
            Their phone then shows a code back to you — tap{' '}
            <span className="font-medium text-ink">Scan their code</span>{' '}
            below and point your camera at it.
          </li>
        </ol>
        {identityText ? (
          <div className="mt-3">
            {startText && <QrShow text={startText} label="Your code -- changes every minute" />}
            <button
              type="button"
              onClick={async () => {
                if (!identityText) return;
                const code = identityText;
                try {
                  await navigator.clipboard.writeText(code);
                  setIdentityCopied(true);
                  setTimeout(() => setIdentityCopied(false), 1500);
                } catch {
                  window.prompt('Copy your code:', code);
                }
              }}
              className="mt-2 w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-sm"
            >
              {identityCopied
                ? '✓ Copied — paste it to them'
                : '📋 Not together? Copy my code (makes an online connection)'}
            </button>
          </div>
        ) : (
          <p className="mt-2 text-sm text-red-600">
            Your identity isn't ready yet.
          </p>
        )}
        <button
          type="button"
          onClick={onScanCamera}
          className={`mt-3 ${primaryBtn}`}
        >
          Scan their code →
        </button>
        <button
          type="button"
          onClick={onScanPaste}
          className="mt-2 w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-sm"
        >
          📋 Paste their code instead
        </button>
        <button
          type="button"
          onClick={onNotHere}
          className="mt-3 w-full text-center text-xs text-muted underline"
        >
          They're not with me right now
        </button>
      </div>
  );
}
