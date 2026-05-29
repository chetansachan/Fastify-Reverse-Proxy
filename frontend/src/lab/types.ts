export type LabIdentity = 'none' | 'customer' | 'admin' | 'expired' | 'wrong-audience' | 'wrong-role';

export interface LabRequestInput {
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: string;
  identity: LabIdentity;
  freshToken?: boolean;
}

export interface LabResponse {
  id: string;
  at: number;
  request: LabRequestInput;
  status: number;
  statusText: string;
  ok: boolean;
  durationMs: number;
  headers: Record<string, string>;
  bodyText: string;
  bodyBytes: number;
  truncated: boolean;
  json: unknown;
  requestId: string | null;
  trace: string | null;
  serverTiming: string | null;
  networkError?: string;
}

export interface LabAnalysisStage {
  key: string;
  name: string;
  description: string;
  index: number;
  status: 'passed' | 'stopped' | 'skipped' | 'unknown';
  origin: 'measured' | 'inferred' | 'none';
  detail: string | null;
  outcome: string | null;
}

export interface LabAnalysis {
  stages: LabAnalysisStage[];
  terminal: LabAnalysisStage | null;
  measured: boolean;
  summary: string;
  networkError: boolean;
}
