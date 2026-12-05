import React from 'react';
import { formatDistanceToNow } from 'date-fns';
import type { CapsuleTimerSummary } from '../types';

/**
 * Task 48: Candle/timer urgency display
 * The flame height is proportional to the time remaining until
 * nextReleaseAt (100% -> 0%), and colours shift from gold (ACTIVE)
 * to orange (GRACE_PERIOD) to extinguished (RELEASED).
 */

const INTERVAL_MS: Record<CapsuleTimerSummary['interval'], number> = {
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
};

const GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

interface CandleTimerProps {
  timer: CapsuleTimerSummary | null | undefined;
  /** Demo mode: intervals are accelerated, so show relative time only */
  compact?: boolean;
}

function getUrgency(timer: CapsuleTimerSummary): {
  flamePercent: number;
  statusLabel: string;
  label: string;
} {
  const now = Date.now();
  const nextRelease = new Date(timer.nextReleaseAt).getTime();

  if (
    timer.status === 'released' ||
    (timer.graceEndsAt &&
      nextRelease < now &&
      new Date(timer.graceEndsAt).getTime() < now)
  ) {
    return { flamePercent: 0, statusLabel: 'Released', label: 'Extinguished' };
  }

  if (timer.status === 'grace_period' || nextRelease < now) {
    // In grace period: the flame is gone but the candle can still be
    // relit by checking in before graceEndsAt
    const graceEnd = timer.graceEndsAt
      ? new Date(timer.graceEndsAt).getTime()
      : nextRelease + GRACE_PERIOD_MS;
    const graceRemaining = Math.max(0, graceEnd - now);
    const graceTotal = GRACE_PERIOD_MS;
    const gracePercent = Math.min(100, (graceRemaining / graceTotal) * 100);
    return {
      flamePercent: 0,
      statusLabel: 'Grace Period',
      label: `Grace period ends ${formatDistanceToNow(graceEnd, {
        addSuffix: true,
      })} (${Math.round(gracePercent)}% of grace remaining)`,
    };
  }

  // ACTIVE: flame proportional to time remaining in the interval
  const intervalMs = INTERVAL_MS[timer.interval] || INTERVAL_MS.day;
  const total = Math.max(1, intervalMs);
  const remaining = Math.max(0, nextRelease - now);
  const flamePercent = Math.min(100, Math.max(2, (remaining / total) * 100));

  return {
    flamePercent,
    statusLabel: 'Active',
    label: `Releases ${formatDistanceToNow(new Date(nextRelease), {
      addSuffix: true,
    })}`,
  };
}

const STATUS_COLORS: Record<string, string> = {
  active: '#f5b942', // gold
  grace_period: '#e8794f', // orange
  released: '#4b5563', // extinguished gray
};

const CandleTimer: React.FC<CandleTimerProps> = ({ timer }) => {
  if (!timer) {
    return <div className="text-xs text-gray-300">No timer data</div>;
  }

  const { flamePercent, statusLabel, label } = getUrgency(timer);
  const color = STATUS_COLORS[timer.status] || STATUS_COLORS.active;

  return (
    <div
      className="flex items-center gap-3 select-none"
      title={label}
      role="img"
      aria-label={`Timer status: ${statusLabel}. ${label}`}
    >
      {/* Candle body */}
      <div
        aria-hidden="true"
        className="flex flex-col items-center justify-end"
      >
        {/* Flame (height proportional to time remaining) */}
        <div
          className="transition-all duration-500 ease-out rounded-t-full"
          style={{
            width: '14px',
            height: `${Math.max(4, (flamePercent / 100) * 40)}px`,
            background:
              flamePercent > 0
                ? `radial-gradient(circle at 50% 70%, ${color} 0%, #fde68a 60%, transparent 100%)`
                : '#374151',
            opacity: flamePercent > 0 ? 0.95 : 0.4,
            boxShadow: flamePercent > 0 ? `0 0 8px 2px ${color}55` : 'none',
          }}
        />
        {/* Wick */}
        <div className="w-0.5 h-1.5 bg-gray-600" />
        {/* Wax */}
        <div className="w-3.5 h-10 rounded-t-sm bg-gradient-to-b from-gray-300 to-gray-500" />
        {/* Holder */}
        <div className="w-8 h-1 rounded bg-gray-600" />
      </div>
      <div>
        <p className="text-sm font-semibold" style={{ color }}>
          {statusLabel}
        </p>
        <p className="text-xs text-gray-400">{label}</p>
      </div>
    </div>
  );
};

export default CandleTimer;
