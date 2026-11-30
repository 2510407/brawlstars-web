export async function loadVerifiedJson<T>(source: { readonly path: string; readonly sha256: string }): Promise<T> {
  const response = await fetch(source.path);
  if (!response.ok) throw new Error(`Could not load data (HTTP ${response.status})`);
  const bytes = await response.arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(value => value.toString(16).padStart(2, '0')).join('');
  if (hash !== source.sha256) throw new Error('Source data identity changed');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
}
