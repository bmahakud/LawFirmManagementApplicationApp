export function resolveDocuMindUrl() {
  if (process.env.NEXT_PUBLIC_DOCU_MIND_URL) return process.env.NEXT_PUBLIC_DOCU_MIND_URL;
  if (typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    return 'http://localhost:3001';
  }
  return 'https://mindmap.diracai.com';
}
