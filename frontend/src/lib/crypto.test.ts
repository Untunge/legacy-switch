/**
 * Test encryption round-trip property
 * Task 38: WebCrypto wrapper utilities (PBKDF2, AES-GCM)
 * Task 56: Encryption tests (PBKDF2, AES-GCM round-trip)
 * **Validates: Requirements 3, 4, 19, 30**
 */

import { describe, it, expect } from 'vitest';
import {
  encrypt,
  decrypt,
  deriveKey,
  sha256,
  wrapCapsulePassphrase,
  unwrapCapsulePassphrase,
} from './crypto';

describe('WebCrypto utilities', () => {
  it('should encrypt and decrypt successfully (round-trip)', async () => {
    const plaintext = 'Secret message for my legacy';
    const passphrase = 'secure_passphrase_12345';

    // Encrypt
    const encrypted = await encrypt(plaintext, passphrase);

    // Verify encrypted data has required fields
    expect(encrypted).toHaveProperty('ciphertext');
    expect(encrypted).toHaveProperty('nonce');
    expect(encrypted).toHaveProperty('salt');
    expect(encrypted.ciphertext).toBeTruthy();
    expect(encrypted.nonce).toBeTruthy();
    expect(encrypted.salt).toBeTruthy();

    // Decrypt
    const decrypted = await decrypt(
      encrypted.ciphertext,
      passphrase,
      encrypted.salt,
      encrypted.nonce
    );

    // Verify plaintext matches
    expect(decrypted).toBe(plaintext);
  });

  it('should fail decryption with wrong passphrase', async () => {
    const plaintext = 'Secret data';
    const passphrase = 'correct_passphrase';
    const wrongPassphrase = 'wrong_passphrase';

    const encrypted = await encrypt(plaintext, passphrase);

    // Try to decrypt with wrong passphrase
    await expect(
      decrypt(
        encrypted.ciphertext,
        wrongPassphrase,
        encrypted.salt,
        encrypted.nonce
      )
    ).rejects.toThrow('Decryption failed');
  });

  it('should fail decryption with tampered ciphertext', async () => {
    const plaintext = 'Secret data';
    const passphrase = 'passphrase';

    const encrypted = await encrypt(plaintext, passphrase);

    // Tamper with ciphertext (flip first byte)
    const tamperedCiphertext =
      encrypted.ciphertext.substring(0, 1) ===
      encrypted.ciphertext.substring(1, 2)
        ? encrypted.ciphertext.replace(/^./, 'aa')
        : encrypted.ciphertext.replace(/^./, 'ff');

    // Try to decrypt tampered data
    await expect(
      decrypt(tamperedCiphertext, passphrase, encrypted.salt, encrypted.nonce)
    ).rejects.toThrow('Decryption failed');
  });

  it('should derive same key from same inputs', async () => {
    const passphrase = 'test_passphrase';
    const salt = new Uint8Array(16).fill(42);

    const key1 = await deriveKey(passphrase, salt);
    const key2 = await deriveKey(passphrase, salt);

    // Keys should be identical (same algorithm, iterations, inputs)
    expect(key1.type).toBe(key2.type);
    expect(key1.algorithm).toEqual(key2.algorithm);
  });

  it('should handle various plaintext types', async () => {
    const passphrases = [
      'simple_pass',
      'pass@with#special$chars%',
      'emoji_🔐_pass',
      'very_long_passphrase_that_exceeds_normal_length_significantly',
    ];

    const plaintexts = [
      'short',
      'Medium length text with some content',
      'Very long text... '.repeat(100),
      '',
      '123456789',
      'JSON: {"key":"value"}',
    ];

    for (const plaintext of plaintexts) {
      for (const passphrase of passphrases) {
        const encrypted = await encrypt(plaintext, passphrase);
        const decrypted = await decrypt(
          encrypted.ciphertext,
          passphrase,
          encrypted.salt,
          encrypted.nonce
        );
        expect(decrypted).toBe(plaintext);
      }
    }
  });

  it('should compute sha256 hash correctly', async () => {
    const data = 'test data for hashing';
    const hash = await sha256(data);

    // Hash should be hex string of 64 characters (256 bits = 32 bytes = 64 hex chars)
    expect(hash).toMatch(/^[0-9a-f]{64}$/);

    // Same data should produce same hash (deterministic)
    const hash2 = await sha256(data);
    expect(hash2).toBe(hash);
  });

  it('should produce different sha256 hashes for different data', async () => {
    const hash1 = await sha256('data1');
    const hash2 = await sha256('data2');

    expect(hash1).not.toBe(hash2);
  });

  it('should handle empty string sha256', async () => {
    const hash = await sha256('');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('should round-trip the stored ciphertext:nonce:salt format used by CapsuleFormPage and ReleasePreviewPage', async () => {
    const plaintext = 'Legacy Switch capsule content for edit-mode decrypt';
    const passphrase = 'correct horse battery staple';

    // Encrypt (as the form does on save)
    const encrypted = await encrypt(plaintext, passphrase);
    const stored = `${encrypted.ciphertext}:${encrypted.nonce}:${encrypted.salt}`;
    const contentHash = await sha256(plaintext);
    expect(contentHash).toMatch(/^[0-9a-f]{64}$/);

    // Split on ':' exactly like CapsuleFormPage.handleDecrypt and
    // ReleasePreviewPage, then decrypt (as the edit/release pages do)
    const parts = stored.split(':');
    expect(parts.length).toBe(3);
    const [ciphertext, nonce, salt] = parts;

    const decrypted = await decrypt(ciphertext, passphrase, salt, nonce);
    expect(decrypted).toBe(plaintext);

    // Wrong passphrase must fail
    await expect(
      decrypt(ciphertext, 'wrong-passphrase', salt, nonce)
    ).rejects.toThrow();
  });

  // ---- Task 56: PBKDF2 key derivation specifics ----

  it('should derive a non-extractable AES-GCM 256-bit key via PBKDF2', async () => {
    const key = await deriveKey('pbkdf2-pass', new Uint8Array(16).fill(7));

    const alg = key.algorithm as unknown as { name: string; length: number };
    expect(key.type).toBe('secret');
    expect(key.extractable).toBe(false);
    expect(key.usages).toEqual(expect.arrayContaining(['encrypt', 'decrypt']));
    expect(alg.name).toBe('AES-GCM');
    expect(alg.length).toBe(256);
  });

  it('should fail decryption when the salt is swapped (PBKDF2 binding)', async () => {
    const encrypted = await encrypt('salt binding test', 'salt-pass');
    const other = await encrypt('other', 'salt-pass');

    // Same passphrase but the other capsule's salt derives a different key
    await expect(
      decrypt(encrypted.ciphertext, 'salt-pass', other.salt, encrypted.nonce)
    ).rejects.toThrow('Decryption failed');
  });

  it('should fail decryption when the nonce is swapped (GCM binding)', async () => {
    const a = await encrypt('nonce binding a', 'n-pass');
    const b = await encrypt('nonce binding b', 'n-pass');

    await expect(
      decrypt(a.ciphertext, 'n-pass', a.salt, b.nonce)
    ).rejects.toThrow('Decryption failed');
  });

  it('should generate a fresh 128-bit salt and 96-bit nonce per encryption', async () => {
    const first = await encrypt('entropy', 'entropy-pass');
    const second = await encrypt('entropy', 'entropy-pass');

    expect(first.salt).toMatch(/^[0-9a-f]{32}$/); // 16 bytes
    expect(first.nonce).toMatch(/^[0-9a-f]{24}$/); // 12 bytes
    expect(first.salt).not.toBe(second.salt);
    expect(first.nonce).not.toBe(second.nonce);
  });

  it('should keep ciphertext length proportional to plaintext (GCM adds 16-byte tag)', async () => {
    for (const len of [0, 1, 16, 100, 1000]) {
      const plaintext = 'x'.repeat(len);
      const encrypted = await encrypt(plaintext, 'len-pass');
      const cipherBytes = encrypted.ciphertext.length / 2;
      expect(cipherBytes).toBe(len + 16);
    }
  });

  it('lets a contact with a different passphrase decrypt via wrapping', async () => {
    const plaintext = 'release me to the trusted contact';
    const capsulePassphrase = 'capsule-secret-123';
    const contactPassphrase = 'contact-secret-456';
    expect(contactPassphrase).not.toBe(capsulePassphrase);

    const encrypted = await encrypt(plaintext, capsulePassphrase);
    const wrapped = await wrapCapsulePassphrase(
      capsulePassphrase,
      contactPassphrase
    );
    expect(wrapped).toMatch(/^[0-9a-f]+:[0-9a-f]{24}:[0-9a-f]{32}$/);
    expect(wrapped).not.toContain(capsulePassphrase);

    const unwrapped = await unwrapCapsulePassphrase(wrapped, contactPassphrase);
    expect(unwrapped).toBe(capsulePassphrase);
    await expect(
      decrypt(encrypted.ciphertext, unwrapped, encrypted.salt, encrypted.nonce)
    ).resolves.toBe(plaintext);
    await expect(
      unwrapCapsulePassphrase(wrapped, 'wrong-contact-passphrase')
    ).rejects.toThrow('Decryption failed');
  });
});
