// Lets a browser ask whether the list it saved is still the newest, and get a
// short "not modified" instead of the whole list. A list is named by when it
// was updated. A retained copy is not named: the browser must learn that the
// latest refresh failed.
export const withRevalidation = (
  request: Request,
  response: Response,
): Response => {
  const updatedAt = response.headers.get('X-Data-Updated-At');
  if (
    updatedAt === null ||
    !response.ok ||
    response.headers.get('X-Data-Stale') === 'true'
  )
    return response;

  const etag = `W/"${updatedAt}"`;
  const headers = new Headers(response.headers);
  headers.set('ETag', etag);

  const known = request.headers
    .get('If-None-Match')
    ?.split(',')
    .map((value) => value.trim());
  if (!known?.includes(etag)) {
    return new Response(response.body, { headers, status: response.status });
  }

  headers.delete('Content-Length');
  headers.delete('Content-Type');

  return new Response(null, { headers, status: 304 });
};
