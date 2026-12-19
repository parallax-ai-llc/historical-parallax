// Cloudflare Worker in front of the static export (wrangler.jsonc).
// Only /api/search runs code: it filters the prebuilt /search-index.json the same
// way lib/articles.ts searchArticles() does (name or nationality, at most 10).
// Retired article ids get a 301 to their merged article (article-redirects.json).
// Every other page request passes the bot gate (bot-gate.js), then is served from static assets.

import { botGateReason, botGateResponse } from "./bot-gate.js";
// Retired article ids (merged duplicates) -> the id that now holds their content.
import articleRedirects from "./article-redirects.json";

// /a/<old>, /a/<old>/ and /a/<old>.html -> 301 to /a/<new>.
function articleRedirect(url) {
  const m = url.pathname.match(/^\/a\/([^/]+?)(?:\.html|\/)?$/);
  const target = m && articleRedirects[decodeURIComponent(m[1])];
  if (!target) return null;
  return Response.redirect(`${url.origin}/a/${target}${url.search}`, 301);
}

let indexPromise = null;

function loadIndex(env, origin) {
  if (!indexPromise) {
    indexPromise = env.ASSETS.fetch(new Request(`${origin}/search-index.json`))
      .then((res) => {
        if (!res.ok) throw new Error(`search index ${res.status}`);
        return res.json();
      })
      .catch((err) => {
        indexPromise = null;
        throw err;
      });
  }
  return indexPromise;
}

function search(index, query, limit) {
  const q = query.trim().toLowerCase();
  if (!q) return index.slice(0, limit);

  const results = [];
  for (const item of index) {
    if (item.name.toLowerCase().includes(q) || item.nationality?.toLowerCase().includes(q)) {
      results.push(item);
      if (results.length >= limit) break;
    }
  }
  return results;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/search") {
      const redirect = articleRedirect(url);
      if (redirect) return redirect;
      const reason = botGateReason(request);
      return reason ? botGateResponse(request, reason) : env.ASSETS.fetch(request);
    }

    const index = await loadIndex(env, url.origin);
    const results = search(index, url.searchParams.get("q") ?? "", 10);
    return Response.json(results, {
      headers: {
        // CDN/browser cache: identical queries are cheap to repeat.
        "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  },
};
