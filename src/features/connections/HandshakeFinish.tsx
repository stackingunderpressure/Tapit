import { primaryBtn } from './handshakeStyles.ts';

/**
 * The responder's finish after scanning (fix list item 8, 2026-11-29). The
 * in-person finish is offered only when they scanned, with the camera, the
 * other phone's fresh code from the last two minutes (`fresh`); otherwise
 * only the online finish (where Nostr is on) or a rescan. Moved out of
 * HandshakeModal to keep it under the 800-line limit.
 */
export function HandshakeFinish({
  canFinishOverNostr,
  fresh,
  busy,
  metInPerson,
  setMetInPerson,
  onInPerson,
  onOnline,
  onScanAgain,
}: {
  canFinishOverNostr: boolean;
  fresh: boolean;
  busy: boolean;
  metInPerson: boolean;
  setMetInPerson: (v: boolean) => void;
  onInPerson: () => void;
  onOnline: () => void;
  onScanAgain: () => void;
}) {
  const inPerson = (
    <>
      <p className="mt-3 text-sm text-muted">
        You scanned their code. Standing together? Show your code back and
        scan theirs once more — the in-person proof.
      </p>
      <button type="button" onClick={onInPerson} disabled={busy} className={`mt-4 ${primaryBtn}`}>
        {busy ? 'Saving…' : 'Yes — show my code back'}
      </button>
    </>
  );

  if (!canFinishOverNostr) {
    return fresh ? (
      inPerson
    ) : (
      <>
        <p className="mt-3 text-sm text-muted">
          This code was pasted, or is not their fresh in-person code. Scan the
          code on their screen with the camera, standing together.
        </p>
        <button type="button" onClick={onScanAgain} className={`mt-4 ${primaryBtn}`}>
          Scan again
        </button>
      </>
    );
  }

  return (
    <>
      {fresh ? (
        inPerson
      ) : (
        <p className="mt-3 text-sm text-muted">
          This code was pasted, or is not their fresh in-person code, so it can
          only make an online connection. Together? Go back and scan the code
          on their screen with the camera.
        </p>
      )}
      <div className="mt-4 rounded-md border border-ink/10 p-3">
        <p className="text-sm text-muted">
          Not together? Send it online instead — it reaches their wallet and
          they approve it there. It records as an online connection.
        </p>
        <label className="mt-2 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={metInPerson}
            onChange={(e) => setMetInPerson(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            We met in person
            <span className="block text-xs text-muted">
              Your word, saved on the record — not the same as the in-person
              proof above.
            </span>
          </span>
        </label>
        <button
          type="button"
          onClick={onOnline}
          disabled={busy}
          className="mt-2 w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-sm"
        >
          {busy ? 'Sending…' : 'Send connection online'}
        </button>
      </div>
    </>
  );
}
