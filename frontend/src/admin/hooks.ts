import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AdminApiError, adminApi } from './client';
import { announce } from '../lib/announcer';
import { shortUrl } from '../lib/format';
import { connectAdminEvents } from './events';
import { deriveMetrics, parsePrometheus, type DerivedMetrics, type MetricsSample } from './metrics';
import { useAdminToken } from './session';
import { useConsoleStore } from './store';
import type { RequestEvent } from './types';

export function useUpstreamsQuery() {
  const noteUpstreams = useConsoleStore((state) => state.noteUpstreams);
  const setLinkState = useConsoleStore((state) => state.setLinkState);

  const query = useQuery({
    queryKey: ['admin', 'upstreams'],
    queryFn: adminApi.upstreams,
    refetchInterval: 2_000,
    retry: 1,
  });

  useEffect(() => {
    if (!query.data) return;
    const transitions = noteUpstreams(query.data);
    for (const transition of transitions) {
      announce(
        `${transition.upstream} ${shortUrl(transition.instance)} ${transition.kind} ${transition.from} to ${transition.to}`,
      );
    }
  }, [query.data, noteUpstreams]);

  useEffect(() => {
    if (query.error instanceof AdminApiError) {
      if (query.error.status === 401 || query.error.status === 403) setLinkState('unauthorized');
      else if (!query.data) setLinkState('unreachable');
    }
  }, [query.error, query.data, setLinkState]);

  return query;
}

export function useHealthQuery() {
  return useQuery({
    queryKey: ['admin', 'health'],
    queryFn: adminApi.health,
    refetchInterval: 2_000,
    retry: 1,
  });
}

export function useMetricsQuery() {
  return useQuery({
    queryKey: ['admin', 'metrics'],
    queryFn: async () => parsePrometheus(await adminApi.metricsText()),
    refetchInterval: 5_000,
    retry: 1,
  });
}

export function useConfigQuery() {
  return useQuery({
    queryKey: ['admin', 'config'],
    queryFn: adminApi.config,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

export function useConfigYamlQuery() {
  return useQuery({
    queryKey: ['admin', 'config-yaml'],
    queryFn: adminApi.configYaml,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

export function useChaosQuery() {
  return useQuery({
    queryKey: ['admin', 'chaos'],
    queryFn: adminApi.chaos,
    refetchInterval: 5_000,
    retry: 1,
  });
}

export interface MetricsPoint {
  at: number;
  derived: DerivedMetrics;
}

export function useMetricsHistory(maxPoints = 120): {
  query: ReturnType<typeof useMetricsQuery>;
  history: MetricsPoint[];
  latest: MetricsPoint | null;
} {
  const query = useMetricsQuery();
  const [history, setHistory] = useState<MetricsPoint[]>([]);
  const previous = useRef<{ at: number; samples: MetricsSample[] } | null>(null);
  const lastSamples = useRef<MetricsSample[] | null>(null);

  useEffect(() => {
    const samples = query.data;
    if (!samples || lastSamples.current === samples) return;
    const now = Date.now();
    const prior = previous.current;
    const derived = deriveMetrics(prior?.samples ?? null, samples, prior ? now - prior.at : 5_000);
    previous.current = { at: now, samples };
    lastSamples.current = samples;
    setHistory((points) => [...points, { at: now, derived }].slice(-maxPoints));
  }, [query.data, maxPoints]);

  return { query, history, latest: history.at(-1) ?? null };
}

export function useAdminEventStream(): void {
  const token = useAdminToken();
  const ingest = useConsoleStore((state) => state.ingest);
  const setLinkState = useConsoleStore((state) => state.setLinkState);
  const queue = useRef<RequestEvent[]>([]);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    const flush = () => {
      frame.current = null;
      if (queue.current.length === 0) return;
      const batch = queue.current;
      queue.current = [];
      ingest(batch);
    };

    const schedule = () => {
      if (frame.current !== null) return;
      frame.current = window.requestAnimationFrame(flush);
    };

    const disconnect = connectAdminEvents({
      onEvent: (event) => {
        queue.current.push(event);
        if (queue.current.length > 2_000) {
          flush();
        } else {
          schedule();
        }
      },
      onState: (state) => setLinkState(state),
    });

    return () => {
      disconnect();
      if (frame.current !== null) window.cancelAnimationFrame(frame.current);
      flush();
    };
  }, [token, ingest, setLinkState]);
}
