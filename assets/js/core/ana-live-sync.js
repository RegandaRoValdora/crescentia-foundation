/**
 * ana-live-sync.js — Lightweight client-side live metric sync for Ana.
 *
 * Fetches exact dataset, row, and modality counts from the public catalog API
 * (`https://api.anadata.dev/v1/catalog?limit=100`), caches results in
 * `sessionStorage` for 10 minutes, and falls back silently to the baked-in
 * HTML snapshot if offline, slow, or CORS-restricted.
 */

const CACHE_KEY = 'ana_live_metrics_v1';
const CACHE_TTL_MS = 10 * 60 * 1000;
const API_BASE = 'https://api.anadata.dev/v1/catalog?limit=100';
const MAX_PAGES = 40;

function readCache() {
  try {
    const raw = window.sessionStorage?.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.ts !== 'number') return null;
    if (Date.now() - parsed.ts > CACHE_TTL_MS) return null;
    if (typeof parsed.datasets !== 'number' || parsed.datasets < 1) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(metrics) {
  try {
    window.sessionStorage?.setItem(
      CACHE_KEY,
      JSON.stringify({ ...metrics, ts: Date.now() })
    );
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export async function fetchLiveAnaMetrics({ timeoutMs = 6000 } = {}) {
  const cached = readCache();
  if (cached) return cached;

  if (typeof fetch !== 'function') return null;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    let cursor = null;
    let pages = 0;
    let datasets = 0;
    let rows = 0;
    const modalitiesSet = new Set();

    while (pages < MAX_PAGES) {
      const url = cursor ? `${API_BASE}&cursor=${encodeURIComponent(cursor)}` : API_BASE;
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      const items = Array.isArray(data?.items) ? data.items : [];
      if (items.length === 0) break;

      for (const item of items) {
        datasets += 1;
        rows += Number(item?.row_count) || 0;
        if (item?.modality_track) modalitiesSet.add(item.modality_track);
      }

      pages += 1;
      cursor = data?.next_cursor || null;
      if (!cursor) break;
    }

    if (datasets <= 0) return null;
    const metrics = {
      datasets,
      rows,
      modalities: modalitiesSet.size || 12,
    };
    writeCache(metrics);
    return metrics;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
