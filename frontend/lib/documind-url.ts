export function resolveDocuMindUrl() {
  if (process.env.NEXT_PUBLIC_DOCU_MIND_URL) return process.env.NEXT_PUBLIC_DOCU_MIND_URL;
  if (typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    return 'http://localhost:3001';
  }
  throw new Error('NEXT_PUBLIC_DOCU_MIND_URL must be configured for this deployment.');
}
