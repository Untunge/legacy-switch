/**
 * Property-based tests for encryption round-trip
 * Task 57: For randomly generated plaintexts, passphrases, salts and
 * nonces, encrypt -> decrypt must return the original plaintext, and
 * any single flipped bit must break decryption (AES-GCM integrity).
 *
 * Property harness: seeded xorshift PRNG so failures are reproducible
 * (no external property-testing dependency needed).
 */

import { describe, it, expect } from 'vitest';
import { encrypt, decrypt, sha256 } from './crypto';

/** Deterministic PRNG (xorshift128) for reproducible random cases */
function makeRng(seed: number) {
  let a = seed || 1;
  return () => {
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    a >>>= 0;
    return a / 0x100000000;
  };
}

// Escaped so the literal cannot contain unpaired surrogates: the
// round-trip property must hold for arbitrary well-formed text
// (BMP letters, accents, CJK, emoji).
const ALPHABET =
  'abcdefghijklmnopqrstuvwxyz' +
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ' +
  '0123456789' +
  ' .,:;!?-_@#$%^&*()[]{}<>/\\\'"\n\t' +
  '\u00e9\u00fc\u00f1\u6f22\u5b57' + // é ü ñ 漢 字
  '\u{1F510}\u{1F389}'; // 🔐 🎉

function randomString(rng: () => number, maxLen: number): string {
  // Array.from iterates code points, so surrogate-pair emoji are never
  // split into lone surrogates by the picker
  const chars = Array.from(ALPHABET);
  const len = Math.floor(rng() * maxLen);
  let s = '';
  for (let i = 0; i < len; i++) {
    s += chars[Math.floor(rng() * chars.length)];
  }
  return s;
}

function randomBytes(rng: () => number, len: number): Uint8Array {
  const b = new Uint8Array(len);
  for (let i = 0; i < len; i++) b[i] = Math.floor(rng() * 256);
  return b;
}

function flipRandomBit(hex: string, rng: () => number): string {
  const byteIndex = Math.floor(rng() * (hex.length / 2));
  const bitIndex = Math.floor(rng() * 8);
  const chars = hex.split('');
  const value = parseInt(hex.substring(byteIndex * 2, byteIndex * 2 + 2), 16);
  const flipped = (value ^ (1 << bitIndex)).toString(16).padStart(2, '0');
  chars[byteIndex * 2] = flipped[0];
  chars[byteIndex * 2 + 1] = flipped[1];
  return chars.join('');
}

const RUNS = 60;

describe('Encryption round-trip properties (Task 57)', () => {
  it('encrypt/decrypt returns the original plaintext for arbitrary inputs', async () => {
    for (let run = 0; run < RUNS; run++) {
      const rng = makeRng(1000 + run);
      const plaintext = randomString(rng, 512);
      const passphrase = randomString(rng, 64) || 'p';

      const encrypted = await encrypt(plaintext, passphrase);
      const decrypted = await decrypt(
        encrypted.ciphertext,
        passphrase,
        encrypted.salt,
        encrypted.nonce
      );
      expect(decrypted).toBe(plaintext);
    }
  });

  it('encrypt/decrypt works with caller-provided salts (edit-mode rekey)', async () => {
    for (let run = 0; run < 20; run++) {
      const rng = makeRng(9000 + run);
      const plaintext = randomString(rng, 256);
      const passphrase = randomString(rng, 48) || 'p';
      const salt = randomBytes(rng, 16);

      const encrypted = await encrypt(plaintext, passphrase, salt);
      expect(encrypted.salt.length).toBe(32); // 16 bytes hex

      const decrypted = await decrypt(
        encrypted.ciphertext,
        passphrase,
        encrypted.salt,
        encrypted.nonce
      );
      expect(decrypted).toBe(plaintext);
    }
  });

  it('produces fresh ciphertexts (random nonce/salt) for the same input', async () => {
    const plaintext = 'same plaintext every time';
    const passphrase = 'same-passphrase';
    const seen = new Set<string>();
    for (let run = 0; run < 10; run++) {
      const encrypted = await encrypt(plaintext, passphrase);
      seen.add(encrypted.ciphertext + encrypted.nonce + encrypted.salt);
      // All still decrypt correctly
      const decrypted = await decrypt(
        encrypted.ciphertext,
        passphrase,
        encrypted.salt,
        encrypted.nonce
      );
      expect(decrypted).toBe(plaintext);
    }
    expect(seen.size).toBe(10);
  });

  it('rejects any single flipped bit in the ciphertext (GCM tag)', async () => {
    for (let run = 0; run < 20; run++) {
      const rng = makeRng(2000 + run);
      const plaintext = randomString(rng, 128);
      const passphrase = 'bitflip-passphrase';

      const encrypted = await encrypt(plaintext, passphrase);
      const tampered = flipRandomBit(encrypted.ciphertext, rng);

      await expect(
        decrypt(tampered, passphrase, encrypted.salt, encrypted.nonce)
      ).rejects.toThrow('Decryption failed');
    }
  });

  it('rejects decryption with a tampered nonce', async () => {
    for (let run = 0; run < 10; run++) {
      const rng = makeRng(3000 + run);
      const encrypted = await encrypt('nonce tamper test', 'np-pass');
      const tamperedNonce = flipRandomBit(encrypted.nonce, rng);

      await expect(
        decrypt(encrypted.ciphertext, 'np-pass', encrypted.salt, tamperedNonce)
      ).rejects.toThrow('Decryption failed');
    }
  });

  it('sha256 is collision-free over random distinct inputs', async () => {
    const rng = makeRng(777);
    const hashes = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const data = randomString(rng, 256) || `fallback-${i}`;
      const hash = await sha256(data);
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      hashes.add(hash);
    }
    expect(hashes.size).toBe(30);
  });
});
