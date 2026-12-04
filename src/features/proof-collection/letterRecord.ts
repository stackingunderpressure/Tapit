import { envelopeId, verifyEnvelope, type Attestation, type Wallet } from 'tapit-attest';
import { anchorQueue } from '../anchoring/anchorQueue.ts';
import type { WorkerHandle } from '../anchoring/anchorWorker.ts';
import { isLetter, LETTER_MARK } from './letters.ts';

/**
 * A letter of reference: one person's signed, dated statement about
 * another ("I know Tom. He is who he says he is."). The writer signs it
 * and sends it; the person it is about keeps it and shows it when they
 * choose. A plain 'credential' record marked with letter_v, so every
 * existing check (signatures, Bitcoin dating, showing it) works unchanged.
 */
export { isLetter, LETTER_MARK } from './letters.ts';

export function defaultStatement(name: string): string {
  return `I know ${name}. They are who they say they are.`;
}

async function queueAnchor(ownerId: string, worker: WorkerHandle | null, att: Attestation) {
  await anchorQueue.upsert(ownerId, {
    digestHex: envelopeId(att),
    state: 'queued',
    anchor: null,
    attempts: 0,
    last_attempt: null,
    last_error: null,
  });
  if (worker) void worker.kick();
}

/** Sign a letter about `aboutKey`. The writer keeps a copy; it goes for a Bitcoin date. */
export async function writeLetter(
  wallet: Wallet,
  ownerId: string,
  worker: WorkerHandle | null,
  aboutKey: string,
  statement: string,
  howWeKnow?: string,
): Promise<Attestation> {
  const text = statement.trim();
  if (!text) throw new Error('Write what you would stand behind first.');
  const signed = wallet.attest({
    kind: 'credential',
    tier: 'routine',
    subject: aboutKey.toLowerCase(),
    fields: {
      [LETTER_MARK]: 1,
      statement: text.slice(0, 500),
      ...(howWeKnow?.trim() ? { how_we_know: howWeKnow.trim().slice(0, 200) } : {}),
    },
  });
  await wallet.hold(signed);
  await queueAnchor(ownerId, worker, signed);
  return signed;
}

/** Keep a letter someone wrote about you. Refuses one that is not genuine or not about you. */
export async function keepLetter(wallet: Wallet, ownerId: string, worker: WorkerHandle | null, envelope: Attestation): Promise<void> {
  if (!isLetter(envelope)) throw new Error('This is not a letter.');
  if (!verifyEnvelope(envelope).valid) throw new Error('This letter’s signature does not check out.');
  const mine = new Set(wallet.keyHistory.map((k) => k.toLowerCase()));
  if (!mine.has(envelope.subject.toLowerCase())) throw new Error('This letter is about someone else.');
  await wallet.hold(envelope);
  await queueAnchor(ownerId, worker, envelope);
}
