export interface Env {
  USERS_API_KEY: string;
  IMAGES_API_KEY: string;
  SESSION_SECRET: string;
  USERS_API_ORIGIN: string;
  IMAGES_API_ORIGIN: string;
  IMAGES_PUBLIC_ORIGIN: string;
  PROOF_DOMAIN: string;
}

export interface Runtime {
  now: () => number;
  fetch: typeof fetch;
  usedPayloads: Map<string, number>;
  rateBuckets: Map<string, { count: number; resetAt: number }>;
}

export function defaultRuntime(): Runtime {
  return {
    now: () => Date.now(),
    fetch: (...args) => fetch(...args),
    usedPayloads: new Map(),
    rateBuckets: new Map()
  };
}
