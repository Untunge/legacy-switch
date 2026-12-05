import React, { useState } from 'react';
import { useSearchParams, useParams } from 'react-router-dom';
import { decrypt, unwrapCapsulePassphrase } from '../lib/crypto';
import { apiFetch } from '../lib/api';

interface CapsulePreview {
  id: string;
  title: string;
  releasedAt?: string | null;
  releasedBy: string;
  encryptedContent: string; // "ciphertext:nonce:salt" (hex)
  wrappedCapsulePassphrase?: string | null;
}

const ReleasePreviewPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { id: capsuleId } = useParams();
  const token = searchParams.get('token');
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [title, setTitle] = useState('');
  const [plaintext, setPlaintext] = useState('');
  const [loading, setLoading] = useState(false);

  /**
   * Task 40: Collect the passphrase FIRST, then POST to
   * /releases/:capsuleId/preview with {token, passphrase}. The backend
   * validates the one-time token and the contact passphrase; the
   * encrypted content is then decrypted in the browser.
   */
  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (!passphrase.length) {
        setError('Enter passphrase to access');
        return;
      }
      if (!capsuleId || !token) {
        setError('Invalid release link');
        return;
      }

      // Validate the release link and get the encrypted content
      const previewResponse = await apiFetch(`/releases/${capsuleId}/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, passphrase }),
      });
      if (!previewResponse.ok) {
        const body = await previewResponse.json().catch(() => null);
        setError(body?.message || 'Invalid release link or passphrase');
        return;
      }
      const json = await previewResponse.json();
      const preview = json.data as CapsulePreview;

      // Parse ciphertext format (ciphertext:nonce:salt) and decrypt
      // in the browser — the server never sees the passphrase content
      const parts = preview.encryptedContent.split(':');
      if (parts.length !== 3) {
        setError('Invalid capsule format');
        return;
      }
      const [ciphertext, nonce, salt] = parts;

      let decrypted: string;
      try {
        // New contacts unwrap the capsule passphrase with their own
        // passphrase; legacy contacts use it directly.
        const capsulePassphrase = preview.wrappedCapsulePassphrase
          ? await unwrapCapsulePassphrase(
              preview.wrappedCapsulePassphrase,
              passphrase
            )
          : passphrase;
        decrypted = await decrypt(ciphertext, capsulePassphrase, salt, nonce);
      } catch (err) {
        setError('Decryption failed. Wrong passphrase?');
        return;
      }

      setTitle(preview.title);
      setPlaintext(decrypted);
      setUnlocked(true);

      // Mark the one-time link as used
      const confirmResponse = await apiFetch(`/releases/${capsuleId}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, passphrase }),
      });
      if (!confirmResponse.ok) {
        // Content was still decrypted; the link may already have been used
        setError('Warning: link confirmation failed');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to access capsule');
    } finally {
      setLoading(false);
    }
  };

  if (!token || !capsuleId) {
    return (
      <main className="min-h-screen bg-gray-900 flex items-center justify-center p-4">
        <div className="bg-red-950 border border-red-700 rounded-lg p-6 max-w-md">
          <h2 className="text-xl font-bold text-red-200 mb-2">
            Invalid Release Link
          </h2>
          <p className="text-gray-300">No token or capsule provided in URL.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-900 flex items-center justify-center p-4">
      <div className="bg-gray-800 border border-purple-800 rounded-lg p-8 max-w-md w-full">
        <h1 className="text-2xl font-bold text-purple-300 mb-2">
          {unlocked ? title : 'Legacy Capsule'}
        </h1>
        {!unlocked && (
          <p className="text-gray-300 mb-6">
            Enter the passphrase you received from the capsule owner to unlock
            this one-time release link.
          </p>
        )}

        {!unlocked ? (
          <form onSubmit={handleUnlock} className="space-y-4">
            <div>
              <label
                htmlFor="release-passphrase"
                className="block text-sm font-medium text-gray-300 mb-2"
              >
                Enter Passphrase to Access
              </label>
              <input
                id="release-passphrase"
                autoComplete="off"
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                required
                minLength={8}
                className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded focus:border-purple-500 outline-none text-gray-100"
              />
            </div>
            {error && (
              <div role="alert" className="text-red-300 text-sm">
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full px-4 py-2 bg-purple-700 hover:bg-purple-600 disabled:opacity-50 rounded font-medium transition"
            >
              {loading ? 'Unlocking...' : 'Unlock Content'}
            </button>
          </form>
        ) : (
          <div className="bg-green-950 border border-green-700 rounded p-4">
            <h2 className="font-semibold text-green-200 mb-3">
              ✓ Content Unlocked
            </h2>
            <div className="bg-gray-700 rounded p-4 max-h-64 overflow-y-auto">
              <p className="text-gray-100 whitespace-pre-wrap">{plaintext}</p>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};

export default ReleasePreviewPage;
