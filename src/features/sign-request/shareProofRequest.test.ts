import { describe, it, expect } from 'vitest';
import { parseSignRequestJson, SignRequestError } from './parseSignRequest.ts';
import { readRecordRequest } from './recordRequestChannel.ts';

const base = {
  v: 1,
  intent: 'share-proof',
  origin: 'Family Bitcoin Game',
  callback: 'https://game.example/',
  nonce: 'n1',
  fields: ['title'],
  title: 'Time capsule',
  purpose: 'Level 2: your time capsule, title only',
  response_channel: { kind: 'nostr', requester_pubkey: 'ab'.repeat(32) },
};

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof SignRequestError ? e.code : "other";
  }
  return undefined;
}

describe("intent 'share-proof'", () => {
  it('parses a request for named fields of a Journal entry, over Nostr', () => {
    const r = parseSignRequestJson(base);
    expect(r).toMatchObject({ intent: 'share-proof', fields: ['title'], title: 'Time capsule', purpose: base.purpose });
    expect(readRecordRequest(base)?.intent).toBe('share-proof');
  });

  it('refuses one without a Nostr reply channel, without fields, or with odd field names', () => {
    const { response_channel: _rc, ...noReply } = base;
    expect(code(() => parseSignRequestJson(noReply))).toBe('invalid_request');
    expect(code(() => parseSignRequestJson({ ...base, fields: [] }))).toBe('invalid_request');
    expect(code(() => parseSignRequestJson({ ...base, fields: ['title/../text'] }))).toBe('invalid_request');
    expect(code(() => parseSignRequestJson({ ...base, fields: Array(9).fill('a') }))).toBe('invalid_request');
    expect(code(() => parseSignRequestJson({ ...base, purpose: '' }))).toBe('invalid_request');
  });

  it('may ask for the recovery record instead of a Journal entry, and nothing else', () => {
    expect(parseSignRequestJson({ ...base, record: 'recovery-succession', fields: ['recovered_at', 'cohort'] })).toMatchObject({ record: 'recovery-succession' });
    expect(code(() => parseSignRequestJson({ ...base, record: 'passphrase' }))).toBe('invalid_request');
    expect(parseSignRequestJson({ ...base, record: 'identity', fields: ['display_name'] })).toMatchObject({ record: 'identity' });
  });

  it('may ask Tapit to write the entry itself, with a fixed title', () => {
    expect(parseSignRequestJson({ ...base, compose: { title: 'Time capsule', category: 'Diary', prompt: 'A note to your future self.' } })).toMatchObject({
      compose: { title: 'Time capsule', category: 'Diary', prompt: 'A note to your future self.' },
    });
    expect(code(() => parseSignRequestJson({ ...base, compose: { title: '' } }))).toBe('invalid_request');
    expect(code(() => parseSignRequestJson({ ...base, compose: 'yes' }))).toBe('invalid_request');
  });
});
