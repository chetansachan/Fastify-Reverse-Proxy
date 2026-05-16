export class ConfigError extends Error {
  readonly errors: readonly string[];

  constructor(errors: readonly string[], message = 'Invalid gateway configuration') {
    super([message, ...errors.map((error) => `  - ${error}`)].join('\n'));
    this.name = 'ConfigError';
    this.errors = errors;
  }
}
