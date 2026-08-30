// Background composition root: hydrates storage, then wires the message
// router and browser event listeners. Loaded last in the background script
// list, so all YTD modules exist by the time this runs.
var YTD = globalThis.YTD || (globalThis.YTD = {});

(async () => {
  const C = YTD.constants;
  const S = YTD.storage;

  await S.init();

  async function broadcast(message) {
    const tabs = await browser.tabs.query({
      url: ["*://www.youtube.com/*", "*://music.youtube.com/*"]
    });
    for (const tab of tabs) {
      // Tabs that just navigated may have no content script yet.
      browser.tabs.sendMessage(tab.id, message).catch(() => {});
    }
  }
  YTD.broadcast = broadcast;

  function filterData() {
    const subs = S.cache.subscriptions;
    const idx = YTD.subscriptions.getIndex();
    return {
      filterEnabled: S.cache.config.filterEnabled,
      // ready:false means no subscription cache has EVER existed; the filter
      // then removes everything (fail closed) and logs loudly.
      ready: subs !== null,
      ids: [...idx.ids],
      handles: [...idx.handles],
      names: [...idx.names],
      fetchedAt: subs ? subs.fetchedAt : null
    };
  }

  const handlers = {
    [C.MSG.PLAYBACK_STATE]: (msg, sender) => {
      if (sender.tab) YTD.timer.reportPlayback(sender.tab.id, msg);
      return { ok: true };
    },

    [C.MSG.CHECK_NAVIGATION]: (msg, sender) => {
      if (sender.tab) YTD.timer.handleGraceNavigation(sender.tab.id, msg.url);
      return YTD.enforcement.decide(msg.url);
    },

    [C.MSG.GET_FILTER_DATA]: () => filterData(),

    [C.MSG.REFRESH_SUBSCRIPTIONS]: () => YTD.subscriptions.refresh(),

    [C.MSG.GET_STATE]: async () => ({
      config: S.cache.config,
      usage: S.cache.usage,
      history: await S.getHistory(),
      subscriptions: S.cache.subscriptions
        ? {
            fetchedAt: S.cache.subscriptions.fetchedAt,
            count: S.cache.subscriptions.channels.length
          }
        : null,
      subsError: S.cache.subsError,
      budgetSeconds: S.cache.config.dailyBudgetMinutes * 60
    }),

    [C.MSG.SET_CONFIG]: async (msg) => {
      const config = await S.setConfig(msg.patch);
      broadcast({ type: C.MSG.CONFIG_UPDATED });
      return config;
    }
  };

  browser.runtime.onMessage.addListener((msg, sender) => {
    const handler = handlers[msg && msg.type];
    if (!handler) return undefined;
    return Promise.resolve(handler(msg, sender));
  });

  // Full-page loads (typed URLs included) go through the same rule engine
  // as SPA navigations.
  browser.webRequest.onBeforeRequest.addListener(
    (details) => {
      YTD.timer.handleGraceNavigation(details.tabId, details.url);
      const decision = YTD.enforcement.decide(details.url);
      return decision.action === "redirect"
        ? { redirectUrl: decision.redirectUrl }
        : {};
    },
    { urls: ["*://*.youtube.com/*"], types: ["main_frame"] },
    ["blocking"]
  );

  // Periodic staleness check for the subscription cache; the actual refresh
  // cadence is config.subscriptionRefreshDays. Also run once now, which
  // covers first run.
  browser.alarms.create("subs-refresh", { periodInMinutes: 360 });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "subs-refresh") YTD.subscriptions.ensureFresh();
  });
  YTD.subscriptions.ensureFresh();

  browser.tabs.onRemoved.addListener((tabId) => YTD.timer.tabRemoved(tabId));
  YTD.timer.start();

  // Restart pickup: declared content scripts do not run in tabs that were
  // already open when the extension (re)started, so inject them
  // programmatically. A freshly injected reporter sends reason:"initial" for
  // an already-playing video, so accrual resumes within seconds.
  const CONTENT_FILES = [
    "/src/config/constants.js",
    "/src/config/selectors.js",
    "/src/content/shorts.js",
    "/src/content/navigation.js",
    "/src/content/playback-reporter.js",
    "/src/content/autoplay.js",
    "/src/content/filter.js"
  ];
  const openTabs = await browser.tabs.query({
    url: ["*://www.youtube.com/*", "*://music.youtube.com/*"]
  });
  const graceId = S.cache.usage.graceVideoId;
  let graceTabSeen = false;
  for (const tab of openTabs) {
    if (graceId && C.parseWatchId(tab.url || "") === graceId) {
      graceTabSeen = true;
      YTD.timer.adoptGraceTab(tab.id);
    }
    try {
      const probe = await browser.tabs.executeScript(tab.id, {
        code: "window.__ytdInjected === true ? 'yes' : ((window.__ytdInjected = true), 'no')"
      });
      if (probe && probe[0] === "yes") continue; // declared scripts already ran
      await browser.tabs.insertCSS(tab.id, { file: "/src/styles/shorts.css" });
      await browser.tabs.insertCSS(tab.id, { file: "/src/styles/filter.css" });
      for (const file of CONTENT_FILES) {
        await browser.tabs.executeScript(tab.id, { file, runAt: "document_idle" });
      }
    } catch (e) {
      // Discarded/unloaded tab; content scripts attach on its next real load.
    }
  }
  // A persisted grace video with no tab still on it is a free replay — drop it.
  if (graceId && !graceTabSeen) YTD.timer.clearGrace();

  YTD.log.info("background ready");
})();
