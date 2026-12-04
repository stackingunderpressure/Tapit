import { useMemo, useState } from 'react';
import { useWallet } from '../wallet-core/useWallet.ts';
import { findVouchingCircleCandidates } from '../connections/findVouchingCircleCandidates.ts';
import { defaultStatement, writeLetter } from './letterRecord.ts';

/**
 * Write a letter for one of your people: your signed, dated word about
 * them. It lands in their Inbox; they keep it and show it when they
 * choose. Your name goes on it, so say only what you would stand behind.
 */
export function WriteLetterSection() {
  const { wallet, ownerId, holdings, anchorWorker, sendEnvelope, save, refresh } = useWallet();
  const people = useMemo(() => findVouchingCircleCandidates(holdings, wallet.identity), [holdings, wallet.identity]);
  const [to, setTo] = useState<string>('');
  const [statement, setStatement] = useState('');
  const [how, setHow] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'busy' } | { kind: 'done'; name: string } | { kind: 'error'; detail: string }>({ kind: 'idle' });
  const person = people.find((p) => p.pubkey === to);

  if (people.length === 0) return null;

  async function send() {
    if (!person) return;
    setState({ kind: 'busy' });
    try {
      const signed = await writeLetter(wallet, ownerId, anchorWorker, person.pubkey, statement || defaultStatement(person.name), how);
      await save();
      await refresh();
      await sendEnvelope(person.pubkey, signed);
      setState({ kind: 'done', name: person.name });
      setTo('');
      setStatement('');
      setHow('');
    } catch (err) {
      setState({ kind: 'error', detail: err instanceof Error ? err.message : 'Could not send the letter.' });
    }
  }

  return (
    <section className="mt-8 rounded-2xl bg-white border border-ink/10 p-5 space-y-3">
      <h2 className="text-base font-semibold">Write a letter for someone</h2>
      <p className="text-sm text-muted leading-relaxed">Your signed, dated word about one of your people. Say only what you would stand behind.</p>
      <label className="block text-sm font-medium">
        For
        <select
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            setState({ kind: 'idle' });
            const p = people.find((x) => x.pubkey === e.target.value);
            if (p) setStatement(defaultStatement(p.name));
          }}
          className="mt-1 w-full min-h-12 rounded-xl border border-ink/15 bg-white px-3 text-sm"
        >
          <option value="">Pick someone</option>
          {people.map((p) => (
            <option key={p.pubkey} value={p.pubkey}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {person && (
        <>
          <label className="block text-sm font-medium">
            What you would stand behind
            <textarea value={statement} onChange={(e) => setStatement(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm font-medium">
            How you know them <span className="text-muted font-normal">(optional)</span>
            <input value={how} onChange={(e) => setHow(e.target.value)} placeholder="Worked together 3 years" className="mt-1 w-full min-h-12 rounded-xl border border-ink/15 bg-white px-3 text-sm" />
          </label>
          <button type="button" disabled={state.kind === 'busy'} onClick={() => void send()} className="w-full min-h-12 rounded-xl bg-ink text-paper text-sm font-medium disabled:opacity-40">
            {state.kind === 'busy' ? 'Signing…' : `Sign and send to ${person.name}`}
          </button>
        </>
      )}
      {state.kind === 'done' && <p className="text-sm text-accent">Sent. It waits in {state.name}'s Inbox for them to keep.</p>}
      {state.kind === 'error' && <p className="text-sm text-red-700">{state.detail}</p>}
    </section>
  );
}
