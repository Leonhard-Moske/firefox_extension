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

  const handlers = {
    [C.MSG.CHECK_NAVIGATION]: (msg) => YTD.enforcement.decide(msg.url),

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
      const decision = YTD.enforcement.decide(details.url);
      return decision.action === "redirect"
        ? { redirectUrl: decision.redirectUrl }
        : {};
    },
    { urls: ["*://*.youtube.com/*"], types: ["main_frame"] },
    ["blocking"]
  );

  YTD.log.info("background ready");
})();
