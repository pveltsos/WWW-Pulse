// HTTP with a timeout, a plain user agent and one retry on network errors
// and 5xx answers.
const USER_AGENT = 'WWW-Pulse/1.0 (feed aggregator; +https://github.com/pveltsos/www-pulse)';

export async function fetchText(url, { timeoutSeconds = 20, accept = '*/*', retries = 1, retryDelay = 1500 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: accept, 'Accept-Language': 'en,fr;q=0.8' },
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutSeconds * 1000),
      });
      if (!res.ok) {
        const error = new Error(`HTTP ${res.status} ${res.statusText}`.trim());
        error.status = res.status;
        if ((res.status < 500 && res.status !== 429) || attempt === retries) throw error;
        lastError = error;
      } else {
        return await res.text();
      }
    } catch (e) {
      const cause = e.cause?.code || e.cause?.message;
      lastError = e.name === 'TimeoutError'
        ? new Error(`timed out after ${timeoutSeconds}s`)
        : cause && !e.status ? new Error(`${e.message} (${cause})`) : e;
      if (e.status && e.status < 500 && e.status !== 429) throw lastError;
    }
    if (attempt < retries) await new Promise((r) => setTimeout(r, retryDelay * (attempt + 1)));
  }
  throw lastError;
}

export async function fetchJson(url, opts = {}) {
  return JSON.parse(await fetchText(url, { ...opts, accept: 'application/json' }));
}
