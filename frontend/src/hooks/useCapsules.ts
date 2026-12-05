import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Capsule, CapsuleListResponse, CapsuleResponse } from '../types';
import { apiFetch } from '../lib/api';

/** Map UI interval labels to the backend timer interval values */
const INTERVAL_MAP: Record<string, 'day' | 'week' | 'month'> = {
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
};

/** Payload for creating a capsule (timer interval uses UI labels) */
export type CreateCapsulePayload = Partial<Capsule> & {
  interval?: 'daily' | 'weekly' | 'monthly';
};

export const useCapsules = () => {
  const queryClient = useQueryClient();

  const { data, isLoading, error } = useQuery({
    queryKey: ['capsules'],
    queryFn: async () => {
      const response = await apiFetch('/capsules', {
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Failed to fetch capsules');
      const json = (await response.json()) as CapsuleListResponse;
      return json.data;
    },
  });

  const createMutation = useMutation({
    mutationFn: async (capsule: CreateCapsulePayload) => {
      const { interval, ...rest } = capsule;
      const body = {
        ...rest,
        interval: INTERVAL_MAP[interval || 'weekly'] || 'day',
      };
      const response = await apiFetch('/capsules', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error('Failed to create capsule');
      const json = (await response.json()) as CapsuleResponse;
      return json.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['capsules'] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      updates,
    }: {
      id: string;
      updates: Partial<Capsule>;
    }) => {
      const response = await apiFetch(`/capsules/${id}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!response.ok) throw new Error('Failed to update capsule');
      const json = (await response.json()) as CapsuleResponse;
      return json.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['capsules'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiFetch(`/capsules/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Failed to delete capsule');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['capsules'] });
    },
  });

  return {
    capsules: data || [],
    isLoading,
    error: error instanceof Error ? error.message : null,
    createCapsule: createMutation.mutate,
    createCapsuleAsync: createMutation.mutateAsync,
    updateCapsule: updateMutation.mutate,
    updateCapsuleAsync: updateMutation.mutateAsync,
    deleteCapsule: deleteMutation.mutate,
    deleteCapsuleAsync: deleteMutation.mutateAsync,
  };
};
