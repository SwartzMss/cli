export interface HttpRuntimeConfig {
  timeoutMs: number;
  maxRetries: number;
  retryBaseDelayMs: number;
}

const defaultConfig: HttpRuntimeConfig = {
  timeoutMs: 20_000,
  maxRetries: 2,
  retryBaseDelayMs: 250,
};

let currentConfig: HttpRuntimeConfig = { ...defaultConfig };

export function configureHttpRuntime(
  updates: Partial<HttpRuntimeConfig>,
): void {
  currentConfig = { ...currentConfig, ...updates };
}

export function getHttpRuntimeConfig(): Readonly<HttpRuntimeConfig> {
  return currentConfig;
}

export function resetHttpRuntimeConfig(): void {
  currentConfig = { ...defaultConfig };
}
