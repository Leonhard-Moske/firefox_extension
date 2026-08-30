// Typed wrapper over browser.storage.local plus the in-memory authoritative
// cache. The background page is the ONLY writer of storage; options/blocked
// pages go through runtime messages. The synchronous `cache` reads are what
// keep the blocking webRequest listener synchronous.
var YTD = globalThis.YTD || (globalThis.YTD = {});

YTD.storage = (() => {
  const C = YTD.constants;

  const cache = {
    config: null,
    usage: null,
    subscriptions: null, // { fetchedAt, channels: [{id, handle, name}] } | null
    subsError: null // { at, message } | null
  };

  // All writes are serialized so heartbeat and transition writes never
  // interleave.
  let queue = Promise.resolve();
  function enqueue(fn) {
    queue = queue.then(fn, fn);
    return queue;
  }

  async function init() {
    const stored = await browser.storage.local.get([
      "config",
      "usage",
      "subscriptions",
      "subscriptionsError"
    ]);
    cache.config = Object.assign({}, C.DEFAULT_CONFIG, stored.config || {});
    cache.usage = stored.usage || {
      dateKey: C.localDateKey(),
      secondsToday: 0,
      graceVideoId: null
    };
    cache.subscriptions = stored.subscriptions || null;
    cache.subsError = stored.subscriptionsError || null;
    if (!stored.config || !stored.usage) {
      await browser.storage.local.set({ config: cache.config, usage: cache.usage });
    }
  }

  function setConfig(patch) {
    cache.config = Object.assign({}, cache.config, patch);
    const config = cache.config;
    return enqueue(() => browser.storage.local.set({ config })).then(() => config);
  }

  function setUsage(usage) {
    cache.usage = usage;
    return enqueue(() => browser.storage.local.set({ usage }));
  }

  function setSubscriptions(subs) {
    if (!subs || !Array.isArray(subs.channels) || subs.channels.length === 0) {
      // Write-side guard: an empty subscription list combined with fail-closed
      // filtering would blank the entire site. Callers keep the previous cache.
      throw new Error("Refusing to store an empty subscription list");
    }
    cache.subscriptions = subs;
    return enqueue(() => browser.storage.local.set({ subscriptions: subs }));
  }

  function setSubsError(err) {
    cache.subsError = err;
    return enqueue(() => browser.storage.local.set({ subscriptionsError: err }));
  }

  async function getHistory() {
    const stored = await browser.storage.local.get("history");
    return stored.history || {};
  }

  function appendHistory(dateKey, seconds) {
    return enqueue(async () => {
      const stored = await browser.storage.local.get("history");
      const history = stored.history || {};
      history[dateKey] = seconds;
      const keys = Object.keys(history).sort();
      while (keys.length > C.HISTORY_MAX_DAYS) {
        delete history[keys.shift()];
      }
      await browser.storage.local.set({ history });
    });
  }

  return {
    cache,
    init,
    setConfig,
    setUsage,
    setSubscriptions,
    setSubsError,
    getHistory,
    appendHistory
  };
})();
