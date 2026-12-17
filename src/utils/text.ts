export function cleanWikiText(raw?: string | null, fallback?: string): string {
  const input = raw || fallback || '';
  if (!input) return '';
  if (!input.includes('<') && !input.includes('&')) {
    return input.replace(/_/g, ' ').trim();
  }
  const doc = new DOMParser().parseFromString(input, 'text/html');
  return (doc.body.textContent || '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
