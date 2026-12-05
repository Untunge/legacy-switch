import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { useQuery } from '@tanstack/react-query';
import { AuditLogResponse } from '../types';

interface AuditVerification {
  valid: boolean;
  entriesChecked: number;
  tamperedEntryIds: string[];
}

const AuditLogPage: React.FC = () => {
  const { id } = useParams();
  const [verification, setVerification] = useState<AuditVerification | null>(
    null
  );
  const [verifyError, setVerifyError] = useState('');
  const [verifying, setVerifying] = useState(false);

  const {
    data: auditLog = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['auditLog', id],
    queryFn: async () => {
      const response = await apiFetch(`/capsules/${id}/audit`);
      if (!response.ok) throw new Error('Failed to fetch audit log');
      const json = (await response.json()) as AuditLogResponse;
      return json.data;
    },
  });

  const verifyHashChain = async () => {
    setVerifying(true);
    setVerifyError('');
    setVerification(null);
    try {
      const response = await apiFetch(`/capsules/${id}/audit/verify`);
      if (!response.ok) throw new Error('Hash chain verification failed');
      const json = (await response.json()) as {
        success: boolean;
        data: AuditVerification;
      };
      setVerification(json.data);
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : 'Hash chain verification could not be completed'
      );
    } finally {
      setVerifying(false);
    }
  };

  if (isLoading)
    return (
      <div role="status" className="text-center py-8">
        Loading audit log...
      </div>
    );

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-3xl font-bold text-purple-300 mb-6">Audit Log</h1>

      <button
        type="button"
        onClick={() => void verifyHashChain()}
        disabled={verifying}
        className="mb-6 px-6 py-2 bg-blue-700 hover:bg-blue-600 disabled:opacity-50 rounded font-medium transition"
      >
        {verifying ? 'Verifying...' : 'Verify Hash Chain'}
      </button>

      {verification?.valid && (
        <div
          role="status"
          className="bg-green-950 border border-green-700 rounded-lg p-4 mb-6"
        >
          <p className="text-green-200">
            ✓ Hash chain verified — {verification.entriesChecked}{' '}
            {verification.entriesChecked === 1 ? 'entry' : 'entries'} checked,
            no tampering detected
          </p>
        </div>
      )}

      {verification && !verification.valid && (
        <div
          role="alert"
          className="bg-red-950 border border-red-700 rounded-lg p-4 mb-6"
        >
          <p className="text-red-200">
            ✗ Tampering detected — {verification.tamperedEntryIds.length} of{' '}
            {verification.entriesChecked} entries failed verification
          </p>
        </div>
      )}

      {verifyError && (
        <div
          role="alert"
          className="bg-red-950 border border-red-700 rounded-lg p-4 mb-6"
        >
          <p className="text-red-200">{verifyError}</p>
        </div>
      )}

      {error && (
        <div role="alert" className="text-red-300 mb-6">
          Failed to load the audit log. Check your connection and try again.
        </div>
      )}

      <div className="space-y-4">
        {auditLog.length === 0 ? (
          <div className="text-center py-8 bg-gray-800 border border-gray-700 rounded-lg">
            <p className="text-gray-300">No audit entries yet</p>
          </div>
        ) : (
          auditLog.map((entry) => (
            <div
              key={entry.id}
              className="bg-gray-800 border border-gray-700 rounded-lg p-4"
            >
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <p className="font-semibold text-purple-300">
                    {entry.action}
                  </p>
                  {entry.resourceType && (
                    <p className="text-sm text-gray-300">
                      {entry.resourceType}: {entry.resourceId}
                    </p>
                  )}
                  <p className="text-xs text-gray-300 mt-2">
                    {new Date(entry.timestamp).toLocaleString()}
                  </p>
                </div>
                {entry.tampered && (
                  <span className="bg-red-900 px-3 py-1 rounded text-sm font-semibold text-red-100">
                    ⚠ TAMPERED
                  </span>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default AuditLogPage;
