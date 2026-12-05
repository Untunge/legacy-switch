import React from 'react';
import { Link } from 'react-router-dom';
import { useCapsules } from '../hooks/useCapsules';
import { formatDistanceToNow } from 'date-fns';
import CandleTimer from '../components/CandleTimer';
import type { Capsule } from '../types';

/**
 * Gap 2 (Requirement 11): Sort capsules by urgency — soonest
 * nextReleaseAt first, released capsules last.
 */
function urgencyScore(capsule: Capsule): number {
  const timer = capsule.timer;
  if (!timer) return Number.MAX_SAFE_INTEGER - 1;
  if (timer.status === 'released') return Number.MAX_SAFE_INTEGER;
  const nextRelease = new Date(timer.nextReleaseAt).getTime();
  if (Number.isNaN(nextRelease)) return Number.MAX_SAFE_INTEGER - 1;
  // Grace period capsules are the most urgent (already past release time)
  if (timer.status === 'grace_period' || nextRelease < Date.now()) return 0;
  return nextRelease;
}

const DashboardPage: React.FC = () => {
  const { capsules, isLoading, error } = useCapsules();

  if (isLoading)
    return (
      <div role="status" className="text-center py-8">
        Loading capsules...
      </div>
    );

  const sorted = [...capsules].sort((a, b) => {
    const diff = urgencyScore(a) - urgencyScore(b);
    // Stable tie-breaker: newest created first
    return diff !== 0
      ? diff
      : new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-3xl font-bold text-purple-300">Your Capsules</h1>
        <Link
          to="/capsule/new"
          className="px-6 py-2 bg-purple-700 hover:bg-purple-600 rounded font-medium transition"
        >
          + New Capsule
        </Link>
      </div>

      {error && (
        <div role="alert" className="text-red-300 mb-4">
          {error}
        </div>
      )}
      {capsules.length === 0 ? (
        <div className="text-center py-12 bg-gray-800 border border-gray-700 rounded-lg">
          <p className="text-gray-300 mb-4">No capsules yet.</p>
          <Link to="/capsule/new" className="text-purple-300 underline">
            Create your first capsule →
          </Link>
        </div>
      ) : (
        <div className="grid gap-4">
          {sorted.map((capsule) => (
            <div
              key={capsule.id}
              className="bg-gray-800 border border-gray-700 rounded-lg p-4 hover:border-purple-600 transition"
            >
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <h2 className="text-lg font-semibold text-purple-300">
                    {capsule.title}
                  </h2>
                  <p className="text-sm text-gray-300 mt-1">
                    {capsule.description || 'No description'}
                  </p>
                  <p className="text-xs text-gray-300 mt-2">
                    Created{' '}
                    {formatDistanceToNow(new Date(capsule.createdAt), {
                      addSuffix: true,
                    })}
                  </p>
                </div>
                <div className="mx-4">
                  <CandleTimer timer={capsule.timer} />
                </div>
                <div className="flex gap-2">
                  <Link
                    to={`/capsule/${capsule.id}`}
                    aria-label={`View capsule ${capsule.title}`}
                    className="px-3 py-1 bg-blue-900 hover:bg-blue-800 rounded text-sm transition"
                  >
                    View
                  </Link>
                  <Link
                    to={`/capsule/${capsule.id}/edit`}
                    aria-label={`Edit capsule ${capsule.title}`}
                    className="px-3 py-1 bg-yellow-900 hover:bg-yellow-800 rounded text-sm transition"
                  >
                    Edit
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default DashboardPage;
