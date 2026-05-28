// [fastify-proxy]: draft implementation v1
import { create } from 'zustand';
import type { CircuitTransition, RequestEvent, UpstreamsSnapshot } from './types';

export type LinkState = 'connecting' | 'live' | 'degraded' | 'reconnecting' | 'unauthorized' | 'unreachable';
export type ToastTone = 'info' | 'ok' | 'warn' | 'bad';

export interface Toast {
  id: string;
  tone: ToastTone;
  title: string;
  message?: string;
}

export interface ConsoleState {
  linkState: LinkState;
  setLinkState: (state: LinkState) => void;

  events: RequestEvent[];
  pending: RequestEvent[];
  paused: boolean;
  totalReceived: number;
  ingest: (batch: RequestEvent[]) => void;
  setPaused: (paused: boolean) => void;
  resume: () => number;
  clearEvents: () => void;

  selectedInstance: string | null;
  selectInstance: (url: string | null) => void;

  transitions: CircuitTransition[];
  noteUpstreams: (snapshot: UpstreamsSnapshot | null) => CircuitTransition[];

  toasts: Toast[];
  pushToast: (toast: Omit<Toast, 'id'>) => string;
  dismissToast: (id: string) => void;
}

const MAX_EVENTS = 5_000;
const MAX_TRANSITIONS = 100;
const lastCircuit = new Map<string, string>();
const lastHealth = new Map<string, string>();
let toastSequence = 0;

function reverseChronological(batch: RequestEvent[]): RequestEvent[] {
  const copy = [...batch];
  copy.reverse();
  return copy;
}

export const useConsoleStore = create<ConsoleState>((set, get) => ({
  linkState: 'connecting',
  setLinkState: (linkState) => set({ linkState }),

  events: [],
  pending: [],
  paused: false,
  totalReceived: 0,

  ingest: (batch) => {
    if (batch.length === 0) return;
    const ordered = reverseChronological(batch);
    set((state) => {
      if (state.paused) {
        return {
          pending: [...ordered, ...state.pending].slice(0, MAX_EVENTS),
          totalReceived: state.totalReceived + batch.length,
        };
      }
      return {
        events: [...ordered, ...state.events].slice(0, MAX_EVENTS),
        totalReceived: state.totalReceived + batch.length,
      };
    });
  },

  setPaused: (paused) => set({ paused }),
  resume: () => {
    const { pending, events } = get();
    set({
      paused: false,
      events: [...pending, ...events].slice(0, MAX_EVENTS),
      pending: [],
    });
    return pending.length;
  },
  clearEvents: () => set({ events: [], pending: [] }),

  selectedInstance: null,
  selectInstance: (selectedInstance) => set({ selectedInstance }),

  transitions: [],
  noteUpstreams: (snapshot) => {
    if (!snapshot) return [];
    const transitions: CircuitTransition[] = [];
    const at = Date.now();

    for (const upstream of Object.values(snapshot.upstreams)) {
      for (const instance of upstream.instances) {
        const key = `${upstream.name}|${instance.url}`;

        const previousCircuit = lastCircuit.get(key);
        if (previousCircuit && previousCircuit !== instance.circuit) {
          transitions.push({
            id: `${key}|circuit|${at}`,
            at,
            upstream: upstream.name,
            instance: instance.url,
            kind: 'circuit',
            from: previousCircuit,
            to: instance.circuit,
          });
        }
        lastCircuit.set(key, instance.circuit);

        const previousHealth = lastHealth.get(key);
        if (previousHealth && previousHealth !== instance.health) {
          transitions.push({
            id: `${key}|health|${at}`,
            at,
            upstream: upstream.name,
            instance: instance.url,
            kind: 'health',
            from: previousHealth,
            to: instance.health,
          });
        }
        lastHealth.set(key, instance.health);
      }
    }

    if (transitions.length > 0) {
      set((state) => ({
        transitions: [...transitions, ...state.transitions].slice(0, MAX_TRANSITIONS),
      }));
    }
    return transitions;
  },

  toasts: [],
  pushToast: (toast) => {
    toastSequence += 1;
    const id = `toast-${toastSequence}`;
    set((state) => ({ toasts: [...state.toasts, { ...toast, id }].slice(-4) }));
    window.setTimeout(() => {
      useConsoleStore.getState().dismissToast(id);
    }, 6_000);
    return id;
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));
