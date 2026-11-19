// Small wrapper around fetch. Cookies are same-origin (the Vite proxy
// handles that in dev), so nothing special is needed for the session.
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.fields = data.fields || {};
    // The rest of the body, e.g. the current task sent with a 409 conflict.
    err.data = data;
    throw err;
  }
  return data;
}
