// Shared constants and helpers. Loaded first in every context (background
// page, content scripts, extension pages); attaches to the shared YTD
// namespace. Definitions are guarded so double-injection is harmless.
var YTD = globalThis.YTD || (globalThis.YTD = {});

if (!YTD.constants) {
  YTD.constants = {
    HEARTBEAT_MS: 15000,
    // 2 × heartbeat: a larger accrual delta means the machine slept or the
    // browser was frozen, so credit at most this much.
    ACCRUAL_CLAMP_MS: 30000,
    FILTER_DEBOUNCE_MS: 100,
    // Scroll-driven sidebar loading: one continuation batch is allowed per
    // scroll gesture near the sidebar's end, within this window, up to the
    // per-page limit.
    FILTER_BATCH_WINDOW_MS: 1000,
    FILTER_EXTRA_BATCH_LIMIT: 20,
    FILTER_SCROLL_MARGIN_PX: 600,
    FILTER_SCROLL_THROTTLE_MS: 500,
    NAV_POLL_MS: 1000,
    AUTOPLAY_POLL_MS: 500,
    AUTOPLAY_POLL_TIMEOUT_MS: 10000,
    SELECTOR_WATCHDOG_DELAY_MS: 2000,
    HISTORY_MAX_DAYS: 90,

    DEFAULT_CONFIG: {
      filterEnabled: true,
      timerEnabled: true,
      dailyBudgetMinutes: 45,
      subscriptionRefreshDays: 7
    },

    URLS: {
      SUBS_FEED: "https://www.youtube.com/feed/subscriptions",
      CHANNELS_FEED: "https://www.youtube.com/feed/channels",
      WATCH_BASE: "https://www.youtube.com/watch?v="
    },

    MSG: {
      PLAYBACK_STATE: "PLAYBACK_STATE",
      CHECK_NAVIGATION: "CHECK_NAVIGATION",
      GET_FILTER_DATA: "GET_FILTER_DATA",
      GET_STATE: "GET_STATE",
      SET_CONFIG: "SET_CONFIG",
      REFRESH_SUBSCRIPTIONS: "REFRESH_SUBSCRIPTIONS",
      SUBSCRIPTIONS_UPDATED: "SUBSCRIPTIONS_UPDATED",
      CONFIG_UPDATED: "CONFIG_UPDATED"
    },

    // Local date, never toISOString (which is UTC).
    localDateKey(d = new Date()) {
      const pad = (n) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    },

    parseWatchId(urlString) {
      try {
        const url = new URL(urlString);
        if (url.pathname === "/watch") return url.searchParams.get("v");
      } catch (e) {
        /* not a URL */
      }
      return null;
    },

    parseShortsId(urlString) {
      try {
        const url = new URL(urlString, "https://www.youtube.com");
        const m = url.pathname.match(/^\/shorts\/([^/?#]+)/);
        if (m) return m[1];
      } catch (e) {
        /* not a URL */
      }
      return null;
    }
  };

  YTD.log = {
    info: (...args) => console.info("[YTD]", ...args),
    warn: (...args) => console.warn("[YTD]", ...args),
    // The early-warning system for YouTube redesigns; grep the console for
    // SELECTOR_MISS and fix src/config/selectors.js.
    selectorMiss(name, context) {
      console.warn(`[YTD] SELECTOR_MISS ${name} on ${context}`);
    }
  };
}
