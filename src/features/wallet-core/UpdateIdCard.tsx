import { useState } from 'react';
import { useWallet } from './useWallet.ts';
import { confirmFaceId } from '../face-unlock/confirm.ts';
import { leafValue } from '../connections/createHandshake.ts';
import { currentIdentity } from './currentIdentity.ts';
import { createIdentityAttestation, FOUNDING_DECLARATION } from './createIdentityAttestation.ts';

// "Update my ID card" (operator, 2026-11-30: "first last name age state and
// it's all default hidden except your first name"). A card made before then
// has no card_v leaf; this offers, once, to sign a new card with the new
// fields. The newest card is the one the wallet uses (currentIdentity.ts);
// the old card stays held, so nothing signed against it breaks. What earlier
// handshakes already received is not taken back -- the screen says so.

const dismissKey = (identity: string) => `tapit/id-card-update-dismissed/${identity}`;
const input =
  'mt-1 w-full rounded-md border border-ink/15 bg-white px-3 py-2 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30';

export function UpdateIdCardPrompt() {
  const { wallet, ownerId, holdings, save, refresh } = useWallet();
  const card = wallet ? currentIdentity(holdings, wallet.identity) : null;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return wallet ? localStorage.getItem(dismissKey(wallet.identity)) === '1' : false;
    } catch {
      return false;
    }
  });
  const [open, setOpen] = useState(false);
  const first0 = card ? leafValue(card, 'display_name') : '';
  const full = card ? leafValue(card, 'full_name') : '';
  const [first, setFirst] = useState(first0);
  const [last, setLast] = useState(() => (card ? leafValue(card, 'last_name') || (full.startsWith(first0 + ' ') ? full.slice(first0.length + 1) : '') : ''));
  const [birthday, setBirthday] = useState(() => (card ? leafValue(card, 'birthday') : ''));
  const [state, setState] = useState(() => (card ? leafValue(card, 'state') || leafValue(card, 'location') : ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!wallet || !ownerId || !card || leafValue(card, 'card_v') === '2' || dismissed) return null;

  function later() {
    try {
      localStorage.setItem(dismissKey(wallet!.identity), '1');
    } catch {
      /* shows again next time */
    }
    setDismissed(true);
  }

  async function sign() {
    if (!first.trim()) {
      setError('Your first name is needed: it is the one thing people see.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await confirmFaceId(ownerId!);
      await createIdentityAttestation(wallet!, {
        displayName: first.trim(),
        lastName: last.trim() || undefined,
        birthday: birthday.trim() || undefined,
        state: state.trim() || undefined,
        declaration: leafValue(card!, 'declaration') || FOUNDING_DECLARATION,
      });
      await save();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update your ID card.');
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="mt-3 rounded-md border border-accent/30 bg-accent/[0.06] p-3 text-sm">
        <p>Your ID card can now hold your last name, birthday and state, with only your first name ever shown when you connect.</p>
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => setOpen(true)} className="min-h-11 rounded-md bg-ink px-4 text-sm font-medium text-paper">
            Update my ID card
          </button>
          <button type="button" onClick={later} className="min-h-11 px-3 text-sm text-muted">
            Not now
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-md border border-ink/15 bg-paper p-3 text-sm">
      <p className="text-muted">
        You sign a new ID card. Only your first name is shown when you connect; the rest stays sealed on this phone. Your old card stays on file so
        nothing you signed before breaks, and people you already connected with keep what their copy showed.
      </p>
      <label className="mt-3 block">
        <span className="font-medium">First name</span>
        <input className={input} value={first} maxLength={64} autoComplete="given-name" onChange={(e) => setFirst(e.target.value)} />
      </label>
      <label className="mt-2 block">
        <span className="font-medium">Last name <span className="text-muted font-normal">(optional, hidden)</span></span>
        <input className={input} value={last} maxLength={80} autoComplete="family-name" onChange={(e) => setLast(e.target.value)} />
      </label>
      <label className="mt-2 block">
        <span className="font-medium">Birthday <span className="text-muted font-normal">(optional, hidden)</span></span>
        <input className={input} type="date" value={birthday} onChange={(e) => setBirthday(e.target.value)} />
      </label>
      <label className="mt-2 block">
        <span className="font-medium">State <span className="text-muted font-normal">(optional, hidden)</span></span>
        <input className={input} value={state} maxLength={60} autoComplete="address-level1" placeholder="Vermont" onChange={(e) => setState(e.target.value)} />
      </label>
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={busy} onClick={() => void sign()} className="min-h-11 flex-1 rounded-md bg-ink px-4 text-sm font-medium text-paper disabled:opacity-40">
          {busy ? 'Signing…' : 'Sign my new ID card'}
        </button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className="min-h-11 px-3 text-sm text-muted">
          Cancel
        </button>
      </div>
      {error && (
        <p className="mt-2 text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
