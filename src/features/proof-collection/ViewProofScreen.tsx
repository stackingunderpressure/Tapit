import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useWallet } from '../wallet-core/useWallet.ts';
import { findVouchingCircleCandidates } from '../connections/findVouchingCircleCandidates.ts';
import { displayNameOf, peerNamesByPubkey } from '../connections/createHandshake.ts';
import { base64UrlDecode } from '../../shared/lib/base64url.ts';
import { parseCollection } from './proofBundle.ts';
import { CollectionVerifyResult } from './CollectionVerifyResult.tsx';

type Ask = { to: 'circle' | 'holder'; text: string; picked: string[] };

/**
 * Someone's letters, opened inside YOUR Tapit: the same checks as /verify,
 * plus which signers you know, a private "check with my people" and "ask
 * for something more current". Messages go as ordinary encrypted chats;
 * nothing is recorded about the person who showed the letters.
 */
export function ViewProofScreen() {
  const [params] = useSearchParams();
  const { wallet, holdings, identity, sendChatMessage } = useWallet();
  const collection = useMemo(() => {
    try {
      return parseCollection(base64UrlDecode(params.get('p') ?? ''));
    } catch {
      return null;
    }
  }, [params]);
  const myName = identity ? displayNameOf(identity) : undefined;
  const known = useMemo(() => {
    const m = peerNamesByPubkey(holdings, wallet.identity, myName);
    m.delete(wallet.identity.toLowerCase());
    return m;
  }, [holdings, wallet.identity, myName]);
  const people = useMemo(() => findVouchingCircleCandidates(holdings, wallet.identity), [holdings, wallet.identity]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const holderName = collection?.holderName ?? 'them';

  async function send() {
    if (!ask || !collection) return;
    const to = ask.to === 'holder' ? [collection.holderNow ?? collection.holder] : ask.picked;
    for (const key of to) await sendChatMessage(key, ask.text.trim());
    setSent(ask.to === 'holder' ? `Asked ${holderName}. Their answer comes to your Inbox.` : 'Asked privately. Answers come to your chats, only to you.');
    setAsk(null);
  }

  return (
    <div className="min-h-screen p-5 max-w-md mx-auto pb-24">
      <header className="flex items-center justify-between py-2">
        <Link to="/" className="text-sm text-muted hover:text-ink min-h-11 flex items-center">
          ← Home
        </Link>
        <h1 className="text-lg font-semibold">Letters shown to you</h1>
        <span className="w-12" aria-hidden />
      </header>
      {!collection ? (
        <p className="mt-4 rounded-2xl bg-white border border-amber-200 p-5 text-sm">This link does not hold any letters.</p>
      ) : (
        <CollectionVerifyResult
          collection={collection}
          knownNames={known}
          onAskAbout={
            people.length
              ? (key, label) =>
                  setAsk({ to: 'circle', picked: [], text: `Quick private question: do you know ${label}? Their Tapit key is ${key}. Is that really them?` })
              : undefined
          }
          onAskHolder={() =>
            setAsk({ to: 'holder', picked: [], text: `Hi ${holderName}, thanks for the letters. Do you have anything more current, from someone I know?` })
          }
        />
      )}
      {sent && <p className="mt-4 rounded-xl bg-accent/10 text-accent p-3 text-sm">{sent}</p>}

      {ask && (
        <div className="fixed inset-0 z-40 flex items-end bg-ink/40" role="dialog" aria-modal="true" aria-label="Send a private message">
          <div className="w-full max-w-md mx-auto rounded-t-2xl bg-white p-5 space-y-3 max-h-[85dvh] overflow-y-auto" style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}>
            <h2 className="text-base font-semibold">{ask.to === 'holder' ? `Ask ${holderName}` : 'Check privately with my people'}</h2>
            {ask.to === 'circle' && (
              <ul className="max-h-48 overflow-y-auto space-y-1">
                {people.map((p) => {
                  const on = ask.picked.includes(p.pubkey);
                  return (
                    <li key={p.pubkey}>
                      <label className="flex items-center gap-3 min-h-11 text-sm">
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => setAsk({ ...ask, picked: on ? ask.picked.filter((k) => k !== p.pubkey) : [...ask.picked, p.pubkey] })}
                          className="h-5 w-5 accent-[#2d6a4f]"
                        />
                        {p.name}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            <textarea value={ask.text} onChange={(e) => setAsk({ ...ask, text: e.target.value })} rows={4} className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setAsk(null)} className="min-h-12 rounded-xl border border-ink/15 text-sm">
                Cancel
              </button>
              <button
                type="button"
                disabled={!ask.text.trim() || (ask.to === 'circle' && ask.picked.length === 0)}
                onClick={() => void send()}
                className="min-h-12 rounded-xl bg-ink text-paper text-sm font-medium disabled:opacity-40"
              >
                Send privately
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
