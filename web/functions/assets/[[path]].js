// Serve game assets from the R2 bucket bound to this Pages project as GAME_ASSETS.
async function serve({ request, env, params }, head = false) {
  if (!env.GAME_ASSETS) return new Response('R2 binding GAME_ASSETS is missing', { status: 503 });
  const parts = Array.isArray(params.path) ? params.path : [params.path];
  if (!parts.length || parts.some(part => !part || part === '.' || part === '..' || part.includes('\\'))) {
    return new Response('Invalid asset path', { status: 400 });
  }
  const key = parts.join('/');
  let object;
  try {
    object = head
      ? await env.GAME_ASSETS.head(key)
      : await env.GAME_ASSETS.get(key, { range: request.headers });
  } catch (error) {
    if (String(error?.message).endsWith('(10039)')) return new Response(null, { status: 416 });
    throw error;
  }
  if (!object) return new Response('Asset not found', { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'public, max-age=3600');
  const range = object.range;
  if (range && !head) {
    const start = range.offset ?? object.size - range.length;
    headers.set('Content-Range', `bytes ${start}-${start + range.length - 1}/${object.size}`);
    headers.set('Content-Length', String(range.length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set('Content-Length', String(object.size));
  return new Response(head ? null : object.body, { headers });
}
export const onRequestGet = context => serve(context);
export const onRequestHead = context => serve(context, true);
