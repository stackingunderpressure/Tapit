import { describe, it, expect, beforeEach } from 'vitest';
import { markSeen, readSeen, unreadCount } from './chatSeen.ts';
import type { ThreadMessage } from './threadMessage.ts';

const PEER = 'A'.repeat(64);
const msg = (direction: 'in' | 'out', ts: number): ThreadMessage => ({ direction, ts, text: 't', peerPubkey: PEER }) as ThreadMessage;

describe('unread chat counts (fix list item 10)', () => {
  beforeEach(() => localStorage.clear());

  it('counts only their messages newer than the last time the thread was open', () => {
    const msgs = [msg('in', 10), msg('out', 11), msg('in', 12), msg('in', 13)];
    expect(unreadCount(msgs, undefined)).toBe(3);
    markSeen('me', PEER, 12);
    expect(unreadCount(msgs, readSeen('me')[PEER.toLowerCase()])).toBe(1);
  });

  it('never moves backwards, and is kept per wallet on this device', () => {
    markSeen('me', PEER, 20);
    markSeen('me', PEER, 5);
    expect(readSeen('me')[PEER.toLowerCase()]).toBe(20);
    expect(readSeen('someone-else')).toEqual({});
  });
});
