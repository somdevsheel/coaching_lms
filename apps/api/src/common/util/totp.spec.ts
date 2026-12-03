import { base32Decode, base32Encode, hotp, totp, verifyTotp } from './totp';

// RFC 6238 Appendix B test secret (SHA1).
const SECRET = Buffer.from('12345678901234567890', 'ascii');

describe('TOTP', () => {
  it('matches RFC 4226 HOTP test vectors', () => {
    expect(hotp(SECRET, 0)).toBe('755224');
    expect(hotp(SECRET, 9)).toBe('520489');
  });

  it('matches RFC 6238 TOTP vectors (8 digits)', () => {
    expect(totp(SECRET, 59_000, 8)).toBe('94287082');
    expect(totp(SECRET, 1111111109_000, 8)).toBe('07081804');
    expect(totp(SECRET, 20000000000_000, 8)).toBe('65353130');
  });

  it('round-trips base32', () => {
    const buf = Buffer.from('hello world, totp!');
    expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
  });

  it('accepts adjacent steps and rejects replays', () => {
    const now = 1_700_000_000_000;
    const prev = totp(SECRET, now - 30_000);
    const step = verifyTotp(SECRET, prev, { nowMs: now });
    expect(step).not.toBeNull();
    expect(verifyTotp(SECRET, prev, { nowMs: now, afterStep: step })).toBeNull();
    expect(verifyTotp(SECRET, totp(SECRET, now - 120_000), { nowMs: now })).toBeNull();
    expect(verifyTotp(SECRET, 'abcdef', { nowMs: now })).toBeNull();
  });
});
