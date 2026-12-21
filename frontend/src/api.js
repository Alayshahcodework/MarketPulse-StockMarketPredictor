// Base URL of the Flask API. Set VITE_API_URL at build time (e.g. in Vercel) for production.
export const API_URL = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000').replace(/\/+$/, '');

async function request(path, { signal } = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, { signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error(`Cannot reach the API at ${API_URL}. Is the backend running?`);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // Non-JSON body (e.g. an HTML error page); handled below.
  }

  if (!response.ok) {
    throw new Error(data?.error || `The API returned an error (HTTP ${response.status}).`);
  }
  return data;
}

export function getHealth(options) {
  return request('/api/health', options);
}

export async function searchSymbols(query, options) {
  const data = await request(`/api/search?query=${encodeURIComponent(query)}`, options);
  return data?.results ?? [];
}

export function getAnalysis(symbol, options) {
  return request(`/api/analysis?symbol=${encodeURIComponent(symbol)}`, options);
}
