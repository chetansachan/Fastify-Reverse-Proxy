declare module 'autocannon' {
  export interface Result {
    requests: { average: number };
    latency: { p50?: number; p99?: number };
    errors: number;
    non2xx: number;
  }

  export interface Options {
    url: string;
    duration: number;
    connections: number;
    headers?: Record<string, string>;
  }

  function autocannon(options: Options, callback: (error: Error | null, result: Result) => void): unknown;
  namespace autocannon {
    function track(instance: unknown, options?: { renderProgressBar?: boolean }): void;
  }

  export = autocannon;
}
