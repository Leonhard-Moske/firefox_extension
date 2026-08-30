// Subscription scrape and cache. Fetches /feed/channels with the user's
// cookies, extracts the embedded ytInitialData blob, and walks it by
// structural shape (not fixed key paths — there is no stable contract).
// Requires the user to be signed in to YouTube in this profile.
var YTD = globalThis.YTD || (globalThis.YTD = {});

YTD.subscriptions = (() => {
  const C = YTD.constants;
  const S = YTD.storage;
  const SEL = YTD.selectors.scrape;

  // Lookup index rebuilt lazily from the cache; handles/names lowercased.
  let index = null;

  function getIndex() {
    if (!index) {
      const ids = new Set();
      const handles = new Set();
      const names = new Set();
      const subs = S.cache.subscriptions;
      if (subs) {
        for (const ch of subs.channels) {
          if (ch.id) ids.add(ch.id);
          if (ch.handle) handles.add(ch.handle.toLowerCase());
          if (ch.name) names.add(ch.name.trim().toLowerCase());
        }
      }
      index = { ids, handles, names };
    }
    return index;
  }

  function extractInitialData(html) {
    for (const marker of SEL.markerPrefixes) {
      const at = html.indexOf(marker);
      if (at === -1) continue;
      const start = html.indexOf("{", at);
      if (start === -1) continue;
      const json = scanBalanced(html, start);
      if (json) return JSON.parse(json);
    }
    throw new Error("ytInitialData marker not found in channels feed HTML");
  }

  // Balanced-brace scan that is string- and escape-aware: the blob contains
  // ';' and '}' inside string values, so slicing on ';</script>' is unsafe.
  function scanBalanced(text, start) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
      } else if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }
    return null;
  }

  function collectChannels(root) {
    const channels = new Map(); // id → {id, handle, name}
    let sawContinuation = false;
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) {
        for (const item of node) stack.push(item);
        continue;
      }
      if (node[SEL.continuationKey]) sawContinuation = true;
      const renderer = node[SEL.channelRendererKey];
      if (renderer && typeof renderer === "object") {
        addChannel(channels, renderer);
      } else if (
        // Second net in case the renderer key is renamed: any object shaped
        // like "a channel" — a UC… id with a title alongside it.
        typeof node.channelId === "string" &&
        SEL.channelIdPattern.test(node.channelId) &&
        node.title
      ) {
        addChannel(channels, node);
      }
      for (const key of Object.keys(node)) stack.push(node[key]);
    }
    return { channels: [...channels.values()], sawContinuation };
  }

  function addChannel(map, renderer) {
    const id = renderer.channelId;
    if (typeof id !== "string" || !SEL.channelIdPattern.test(id) || map.has(id)) return;

    let handle = null;
    const browse = renderer.navigationEndpoint && renderer.navigationEndpoint.browseEndpoint;
    const base = browse && browse.canonicalBaseUrl;
    if (typeof base === "string" && base.startsWith("/@")) handle = base.slice(1);
    if (!handle) {
      // On /feed/channels the handle currently rides in subscriberCountText.
      const sct = renderer.subscriberCountText && renderer.subscriberCountText.simpleText;
      if (typeof sct === "string" && sct.startsWith("@")) handle = sct;
    }

    let name = null;
    const title = renderer.title;
    if (title) {
      if (typeof title.simpleText === "string") name = title.simpleText;
      else if (Array.isArray(title.runs)) name = title.runs.map((r) => r.text).join("");
    }

    map.set(id, { id, handle, name });
  }

  async function refresh() {
    try {
      const resp = await fetch(C.URLS.CHANNELS_FEED, { credentials: "include" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} fetching channels feed`);
      const html = await resp.text();
      const data = extractInitialData(html);
      const { channels, sawContinuation } = collectChannels(data);
      if (channels.length === 0) {
        throw new Error(
          "Parsed 0 channels — either not signed in to YouTube in this profile, or the ytInitialData schema changed"
        );
      }
      if (sawContinuation) {
        YTD.log.warn(
          "channels feed contains a continuation — the subscription list may be truncated and missing channels will be over-filtered"
        );
      }
      await S.setSubscriptions({ fetchedAt: Date.now(), channels });
      await S.setSubsError(null);
      index = null;
      YTD.log.info(`subscription refresh ok: ${channels.length} channels`);
      if (YTD.broadcast) YTD.broadcast({ type: C.MSG.SUBSCRIPTIONS_UPDATED });
      return { ok: true, count: channels.length };
    } catch (e) {
      // Keep the previous cache — never replace it with nothing.
      YTD.log.warn("subscription refresh FAILED (previous cache kept):", e.message);
      await S.setSubsError({ at: Date.now(), message: e.message });
      return { ok: false, error: e.message };
    }
  }

  async function ensureFresh() {
    const subs = S.cache.subscriptions;
    const maxAgeMs = S.cache.config.subscriptionRefreshDays * 24 * 3600 * 1000;
    if (!subs || Date.now() - subs.fetchedAt > maxAgeMs) await refresh();
  }

  return { refresh, ensureFresh, getIndex };
})();
