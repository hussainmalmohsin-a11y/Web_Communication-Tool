// Used when the response has no { error } of its own, e.g. a proxy or
// gateway answered instead of our server.
function fallbackMessage(status) {
  if (status === 502 || status === 503 || status === 504) {
    return 'The server is not responding right now. Try again in a moment.';
  }
  if (status === 413) return 'That is too large to send.';
  return 'Something went wrong. Try again in a moment.';
}

// Small wrapper around fetch. Cookies are same-origin (the Vite proxy
// handles that in dev), so nothing special is needed for the session.
export async function api(path, { method = 'GET', body } = {}) {
  // FormData (file uploads) goes as is. The browser sets the multipart
  // Content-Type itself, including the boundary, so we must not set it.
  const isForm = body instanceof FormData;
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // fetch only throws when no answer came back at all (offline, server down).
    const err = new Error("Can't reach the server. Check your connection and try again.");
    err.status = 0;
    err.fields = {};
    err.data = {};
    throw err;
  }

  if (res.status === 204) return null;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || fallbackMessage(res.status));
    err.status = res.status;
    err.fields = data.fields || {};
    // The rest of the body, e.g. the current task sent with a 409 conflict.
    err.data = data;
    throw err;
  }
  return data;
}
