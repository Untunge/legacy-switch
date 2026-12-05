import React from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useCapsules } from '../hooks/useCapsules';
import { useCheckIn } from '../hooks/useCheckIn';
import { useContacts } from '../hooks/useContacts';
import CandleTimer from '../components/CandleTimer';
import { AuditLogResponse, AuditLogEntry } from '../types';
import { apiFetch } from '../lib/api';

/**
 * Task 49: Round a timestamp to 1-hour precision for
 * privacy-preserving display of check-in history
 */
function roundToHour(iso: string): string {
  const date = new Date(iso);
  date.setMinutes(0, 0, 0);
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
  });
}

const CapsuleDetailPage: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { capsules, deleteCapsuleAsync } = useCapsules();
  const { checkIn, isPending, error: checkInError } = useCheckIn();
  const { contacts } = useContacts(id);

  const capsule = capsules.find((c) => c.id === id);

  // Task 49: Check-in history sourced from the capsule audit log
  const { data: auditLog = [] } = useQuery({
    queryKey: ['auditLog', id],
    queryFn: async () => {
      if (!id) return [] as AuditLogEntry[];
      const response = await apiFetch(`/capsules/${id}/audit`, {
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Failed to fetch audit log');
      const json = (await response.json()) as AuditLogResponse;
      return json.data;
    },
    enabled: !!id,
  });

  const checkins = auditLog
    .filter((entry) => entry.action === 'checkin')
    .sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    )
    .slice(0, 5);

  if (!capsule) {
    return <div className="text-center py-8">Capsule not found</div>;
  }

  const handleCheckIn = () => {
    if (id) checkIn(id);
  };

  const handleDelete = async () => {
    if (window.confirm('Are you sure?')) {
      if (id) await deleteCapsuleAsync(id);
      navigate('/dashboard');
    }
  };

  return (
    <div className="max-w-2xl mx-auto">
      <div className="bg-gray-800 border border-gray-700 rounded-lg p-6 mb-6">
        <div className="flex justify-between items-start">
          <div>
            <h1 className="text-3xl font-bold text-purple-300 mb-2">
              {capsule.title}
            </h1>
            {capsule.description && (
              <p className="text-gray-300 mb-4">{capsule.description}</p>
            )}
          </div>
          {/* Task 48: candle/timer urgency display */}
          <CandleTimer timer={capsule.timer} />
        </div>
        <div className="bg-gray-700 rounded p-4 mb-6">
          <h3 className="font-semibold text-gray-300 mb-2">Content Preview</h3>
          <p className="text-gray-300 whitespace-pre-wrap truncate max-h-32">
            {capsule.encryptedContent}
          </p>
        </div>
        {checkInError && (
          <div role="alert" className="text-red-300 mb-4">
            {checkInError}
          </div>
        )}
        <div className="flex gap-4">
          <button
            onClick={handleCheckIn}
            disabled={isPending}
            className="px-6 py-2 bg-green-700 hover:bg-green-600 disabled:opacity-50 rounded font-medium"
          >
            {isPending ? 'Checking in...' : '✓ Check In'}
          </button>
          <Link
            to={`/capsule/${id}/edit`}
            className="px-6 py-2 bg-yellow-800 hover:bg-yellow-700 rounded font-medium"
          >
            Edit
          </Link>
          <Link
            to={`/audit/${id}`}
            className="px-6 py-2 bg-blue-700 hover:bg-blue-600 rounded font-medium"
          >
            Audit
          </Link>
          <button
            onClick={() => void handleDelete()}
            className="px-6 py-2 bg-red-700 hover:bg-red-600 rounded font-medium"
          >
            Delete
          </button>
        </div>
      </div>

      {/* Task 49: check-in history (timestamps rounded to 1-hour precision) */}
      <div className="bg-gray-800 border border-gray-700 rounded-lg p-6 mb-6">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-xl font-semibold text-purple-300">
            Recent Check-ins
          </h2>
          <Link
            to={`/audit/${id}`}
            className="text-sm text-purple-300 underline"
          >
            View Full History
          </Link>
        </div>
        {checkins.length === 0 ? (
          <p className="text-gray-300">No check-ins recorded yet.</p>
        ) : (
          <ul className="space-y-2">
            {checkins.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center gap-3 bg-gray-700 rounded px-3 py-2"
              >
                <span aria-hidden="true" className="text-green-300">
                  ✓
                </span>
                <span className="text-gray-100">
                  Checked in at {roundToHour(entry.timestamp)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bg-gray-800 border border-gray-700 rounded-lg p-6">
        <h2 className="text-xl font-semibold text-purple-300 mb-4">
          Contacts ({contacts.length})
        </h2>
        {contacts.length === 0 ? (
          <p className="text-gray-300">No contacts</p>
        ) : (
          contacts.map((c) => (
            <div
              key={c.id}
              className="flex justify-between bg-gray-700 p-3 rounded mb-2"
            >
              <div>
                <p className="font-medium text-gray-100">{c.name || c.email}</p>
              </div>
              <span className="text-xs bg-gray-600 px-2 py-1 rounded">
                {c.released ? 'Released' : 'Pending'}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default CapsuleDetailPage;
