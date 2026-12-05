import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useCapsules } from '../hooks/useCapsules';
import { useContacts } from '../hooks/useContacts';
import { encrypt, decrypt, sha256, wrapCapsulePassphrase } from '../lib/crypto';
import { apiFetch } from '../lib/api';

interface CapsuleFormPageProps {
  mode: 'create' | 'edit';
}

interface PendingContact {
  email: string;
  name?: string;
  passphrase: string;
}

const CapsuleFormPage: React.FC<CapsuleFormPageProps> = ({ mode }) => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { capsules, createCapsuleAsync, updateCapsuleAsync } = useCapsules();
  // In edit mode, the capsule already exists so contacts are managed directly
  const {
    contacts: existingContacts,
    addContactAsync,
    removeContact,
  } = useContacts(mode === 'edit' ? id : undefined);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [content, setContent] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [passphraseConfirm, setPassphraseConfirm] = useState('');
  const [interval, setInterval] = useState<'daily' | 'weekly' | 'monthly'>(
    'weekly'
  );
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [decryptionKey, setDecryptionKey] = useState(''); // For edit mode
  const [originalPassphrase, setOriginalPassphrase] = useState('');
  // Task 46: contacts collected while the capsule does not exist yet
  const [pendingContacts, setPendingContacts] = useState<PendingContact[]>([]);
  const [contactEmail, setContactEmail] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPassphrase, setContactPassphrase] = useState('');
  const [contactError, setContactError] = useState('');

  useEffect(() => {
    if (mode === 'edit' && id) {
      const capsule = capsules.find((c) => c.id === id);
      if (capsule) {
        setTitle(capsule.title);
        setDescription(capsule.description || '');
        // Task 39: For edit, we keep encrypted content and ask for passphrase
        // The actual decryption happens when user provides passphrase
        setContent(''); // Will be populated after decryption
      }
    }
  }, [mode, id, capsules]);

  const handleDecrypt = async () => {
    if (!decryptionKey.length) {
      setError('Enter passphrase to decrypt');
      return;
    }

    const capsule = capsules.find((c) => c.id === id);
    if (!capsule) return;

    try {
      // Task 39: encryptedContent is "ciphertext:nonce:salt" (hex).
      // Split it and decrypt with the passphrase, reusing the stored
      // salt and nonce — contentHash is a hash of the plaintext only.
      const parts = capsule.encryptedContent.split(':');
      if (parts.length !== 3) {
        setError('Invalid capsule format');
        return;
      }
      const [ciphertext, nonce, salt] = parts;

      const decrypted = await decrypt(ciphertext, decryptionKey, salt, nonce);
      setContent(decrypted);
      setPassphrase(decryptionKey);
      setPassphraseConfirm(decryptionKey);
      setOriginalPassphrase(decryptionKey);
      setDecryptionKey('');
    } catch (err) {
      setError('Failed to decrypt. Wrong passphrase?');
    }
  };

  /** Add a contact to the form (create mode: local; edit mode: via API) */
  const handleAddContact = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setContactError('');

    if (!contactEmail.includes('@')) {
      setContactError('Valid email is required');
      return;
    }
    if (contactPassphrase.length < 8) {
      setContactError('Contact passphrase must be at least 8 characters');
      return;
    }

    const contact = {
      email: contactEmail.trim(),
      name: contactName.trim() || undefined,
      passphrase: contactPassphrase,
    };

    if (mode === 'edit' && id) {
      if (!passphrase) {
        setContactError(
          'Decrypt the capsule first so the contact passphrase can wrap the capsule passphrase.'
        );
        return;
      }
      try {
        const wrappedCapsulePassphrase = await wrapCapsulePassphrase(
          passphrase,
          contact.passphrase
        );
        await addContactAsync({ ...contact, wrappedCapsulePassphrase });
        setContactEmail('');
        setContactName('');
        setContactPassphrase('');
      } catch (err) {
        setContactError(
          err instanceof Error ? err.message : 'Failed to add contact'
        );
      }
    } else {
      setPendingContacts([...pendingContacts, contact]);
      setContactEmail('');
      setContactName('');
      setContactPassphrase('');
    }
  };

  /** Submit the pending contacts for a newly created capsule */
  const submitContactsForCapsule = async (
    capsuleId: string,
    list: PendingContact[]
  ) => {
    for (const contact of list) {
      try {
        const wrappedCapsulePassphrase = await wrapCapsulePassphrase(
          passphrase,
          contact.passphrase
        );
        const response = await apiFetch(`/capsules/${capsuleId}/contacts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...contact, wrappedCapsulePassphrase }),
        });
        if (!response.ok) throw new Error('Failed to add contact');
      } catch (err) {
        // Surface but do not block saving of the capsule itself
        setError('Capsule saved, but a contact could not be added.');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (passphrase !== passphraseConfirm) {
      setError('Passphrases do not match');
      return;
    }

    if (passphrase.length < 8) {
      setError('Passphrase must be at least 8 characters');
      return;
    }

    if (
      mode === 'edit' &&
      originalPassphrase &&
      passphrase !== originalPassphrase &&
      existingContacts.length > 0
    ) {
      setError(
        'Remove existing contacts before changing the capsule passphrase, then re-add them so their wrapped passphrases stay valid.'
      );
      return;
    }

    setLoading(true);
    try {
      // Task 39: Encrypt content with WebCrypto PBKDF2+AES-GCM
      const encrypted = await encrypt(content, passphrase);
      const contentHash = await sha256(content);

      const capsuleData = {
        title,
        description,
        encryptedContent: `${encrypted.ciphertext}:${encrypted.nonce}:${encrypted.salt}`,
        contentHash, // sha256 of the plaintext
        interval,
      };

      if (mode === 'create') {
        // Create the capsule first, then submit the collected contacts
        const created = await createCapsuleAsync(capsuleData);
        await submitContactsForCapsule(created.id, pendingContacts);
      } else if (id) {
        await updateCapsuleAsync({ id, updates: capsuleData });
      }

      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save capsule');
    } finally {
      setLoading(false);
    }
  };

  const displayedContacts =
    mode === 'edit'
      ? existingContacts.map((c) => ({
          id: c.id,
          email: c.email,
          name: c.name,
        }))
      : pendingContacts.map((c, i) => ({
          id: `pending-${i}`,
          email: c.email,
          name: c.name,
        }));

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-3xl font-bold text-purple-300 mb-6">
        {mode === 'create' ? 'Create Capsule' : 'Edit Capsule'}
      </h1>

      <form
        onSubmit={handleSubmit}
        className="bg-gray-800 border border-gray-700 rounded-lg p-6 space-y-4"
      >
        <div>
          <label
            htmlFor="capsule-title"
            className="block text-sm font-medium text-gray-300 mb-2"
          >
            Title
          </label>
          <input
            id="capsule-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded focus:border-purple-500 outline-none text-gray-100"
          />
        </div>

        <div>
          <label
            htmlFor="capsule-description"
            className="block text-sm font-medium text-gray-300 mb-2"
          >
            Description
          </label>
          <textarea
            id="capsule-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded focus:border-purple-500 outline-none text-gray-100 h-24"
          />
        </div>

        {mode === 'edit' && !content && (
          <div className="bg-blue-950 border border-blue-700 rounded p-4">
            <label
              htmlFor="decrypt-passphrase"
              className="block text-sm font-medium text-blue-300 mb-2"
            >
              Decrypt Existing Content
            </label>
            <div className="flex gap-2">
              <input
                id="decrypt-passphrase"
                type="password"
                value={decryptionKey}
                onChange={(e) => setDecryptionKey(e.target.value)}
                placeholder="Enter passphrase to decrypt"
                minLength={8}
                className="flex-1 px-4 py-2 bg-blue-900 border border-blue-600 rounded focus:border-blue-400 outline-none text-gray-100"
              />
              <button
                type="button"
                onClick={handleDecrypt}
                className="px-4 py-2 bg-blue-700 hover:bg-blue-600 rounded font-medium transition"
              >
                Decrypt
              </button>
            </div>
          </div>
        )}

        <div>
          <label
            htmlFor="capsule-content"
            className="block text-sm font-medium text-gray-300 mb-2"
          >
            Content
          </label>
          <textarea
            id="capsule-content"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            required
            className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded focus:border-purple-500 outline-none text-gray-100 h-32"
          />
        </div>

        <div>
          <label
            htmlFor="capsule-passphrase"
            className="block text-sm font-medium text-gray-300 mb-2"
          >
            Passphrase
          </label>
          <input
            id="capsule-passphrase"
            autoComplete="off"
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            required
            minLength={8}
            className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded focus:border-purple-500 outline-none text-gray-100"
          />
          <p className="text-xs text-gray-400 mt-1">
            At least 8 characters. Used for encryption, never sent to server.
          </p>
        </div>

        <div>
          <label
            htmlFor="capsule-passphrase-confirm"
            className="block text-sm font-medium text-gray-300 mb-2"
          >
            Confirm Passphrase
          </label>
          <input
            id="capsule-passphrase-confirm"
            autoComplete="off"
            type="password"
            value={passphraseConfirm}
            onChange={(e) => setPassphraseConfirm(e.target.value)}
            required
            minLength={8}
            className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded focus:border-purple-500 outline-none text-gray-100"
          />
        </div>

        <div>
          <label
            htmlFor="capsule-interval"
            className="block text-sm font-medium text-gray-300 mb-2"
          >
            Check-in Interval
          </label>
          <select
            id="capsule-interval"
            value={interval}
            onChange={(e) => setInterval(e.target.value as any)}
            className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded focus:border-purple-500 outline-none text-gray-100"
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </div>

        {/* Task 46: Trusted contacts section */}
        <div className="bg-gray-900 border border-gray-700 rounded p-4">
          <h2 className="text-lg font-semibold text-purple-300 mb-2">
            Trusted Contacts
          </h2>
          <p className="text-xs text-gray-400 mb-4">
            Contacts receive a one-time release link when the timer expires.
            Each contact can use their own passphrase; it wraps the capsule
            passphrase in your browser and is never stored in plaintext.
          </p>

          <div className="space-y-2 mb-4">
            <label
              htmlFor="contact-email"
              className="block text-sm text-gray-300"
            >
              Contact email
            </label>
            <input
              id="contact-email"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddContact();
                }
              }}
              type="email"
              autoComplete="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="Contact email"
              required
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded focus:border-purple-500 outline-none text-gray-100"
            />
            <label
              htmlFor="contact-name"
              className="block text-sm text-gray-300"
            >
              Contact name (optional)
            </label>
            <input
              id="contact-name"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddContact();
                }
              }}
              type="text"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Name (optional)"
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded focus:border-purple-500 outline-none text-gray-100"
            />
            <label
              htmlFor="contact-passphrase"
              className="block text-sm text-gray-300"
            >
              Contact passphrase (at least 8 characters)
            </label>
            <input
              id="contact-passphrase"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddContact();
                }
              }}
              type="password"
              autoComplete="new-password"
              value={contactPassphrase}
              onChange={(e) => setContactPassphrase(e.target.value)}
              placeholder="Contact passphrase (min 8 characters)"
              minLength={8}
              required
              className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded focus:border-purple-500 outline-none text-gray-100"
            />
            {contactError && (
              <div role="alert" className="text-red-300 text-sm">
                {contactError}
              </div>
            )}
            <button
              type="button"
              onClick={() => void handleAddContact()}
              className="px-4 py-2 bg-blue-700 hover:bg-blue-600 rounded font-medium transition"
            >
              Add Contact
            </button>
          </div>

          {displayedContacts.length > 0 && (
            <ul className="space-y-2">
              {displayedContacts.map((c) => (
                <li
                  key={c.id}
                  className="flex justify-between items-center bg-gray-700 rounded px-3 py-2"
                >
                  <span className="text-gray-100">
                    {c.name ? `${c.name} — ` : ''}
                    {c.email}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (mode === 'edit') {
                        removeContact(c.id);
                      } else {
                        const idx = parseInt(c.id.replace('pending-', ''), 10);
                        setPendingContacts(
                          pendingContacts.filter((_, i) => i !== idx)
                        );
                      }
                    }}
                    aria-label={`Remove contact ${c.email}`}
                    className="text-red-300 underline text-sm"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error && (
          <div role="alert" className="text-red-300 text-sm">
            {error}
          </div>
        )}

        <div className="flex gap-4 pt-4">
          <button
            type="submit"
            disabled={loading}
            className="flex-1 px-4 py-2 bg-purple-700 hover:bg-purple-600 disabled:opacity-50 rounded font-medium transition"
          >
            {loading ? 'Saving...' : 'Save Capsule'}
          </button>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="flex-1 px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded font-medium transition"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
};

export default CapsuleFormPage;
