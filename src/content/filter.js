// Subscription filtering of the watch-page sidebar and endscreen video wall,
// the JS fallback for Shorts cards, and the SELECTOR_MISS watchdog.
//
// Fail closed: a card whose channel cannot be resolved is removed. The guard
// against an accidentally empty subscription list lives on the scrape/write
// side (background), NOT here — filtering with an empty set intentionally
// blanks the surfaces.
var YTD = globalThis.YTD || (globalThis.YTD = {});

if (!YTD.filter) {
  YTD.filter = (() => {
    const C = YTD.constants;
    const SEL = YTD.selectors;
    const isMainSite = location.hostname === "www.youtube.com";

    let filterEnabled = false;
    let ready = false;
    let sets = { ids: new Set(), handles: new Set(), names: new Set() };
    let debounceTimer = null;
    let observedSidebar = null;
    let observedEndscreen = null;
    let sidebarObserver = null;
    let endscreenObserver = null;
    let observerPoll = null;
    let watchdogTimer = null;
    let warnedEmpty = false;
    let debugSamples = 0;

    async function refreshData() {
      try {
        const data = await browser.runtime.sendMessage({ type: C.MSG.GET_FILTER_DATA });
        if (!data) return;
        filterEnabled = data.filterEnabled;
        ready = data.ready;
        sets = {
          ids: new Set(data.ids),
          handles: new Set(data.handles),
          names: new Set(data.names)
        };
        warnedEmpty = false;
        YTD.log.info(
          `filter data: ready=${ready} ids=${sets.ids.size} handles=${sets.handles.size} names=${sets.names.size}`
        );
        schedule();
      } catch (e) {
        /* background mid-reload; next navigation retries */
      }
    }

    // --- channel resolution: UC id → @handle → display name, in that order ---

    function resolveChannel(card) {
      const link = card.querySelector(SEL.watch.cardChannelLink);
      if (link) {
        const href = link.getAttribute("href") || "";
        const id = href.match(/\/channel\/(UC[0-9A-Za-z_-]{22})/);
        if (id) return { tier: "id", key: id[1] };
        const handle = href.match(/\/(@[^/?#]+)/);
        if (handle) return { tier: "handle", key: handle[1].toLowerCase() };
      }
      const nameEl = SEL.q(card, SEL.watch.cardChannelName);
      if (nameEl && nameEl.textContent.trim()) {
        return { tier: "name", key: nameEl.textContent.trim().toLowerCase() };
      }
      return null;
    }

    function isSubscribed(resolved) {
      if (!resolved) return false;
      if (resolved.tier === "id") return sets.ids.has(resolved.key);
      if (resolved.tier === "handle") return sets.handles.has(resolved.key);
      return sets.names.has(resolved.key);
    }

    // --- surfaces ---

    function cardFingerprint(card) {
      const titleEl = SEL.q(card, SEL.watch.cardTitle);
      const nameEl = SEL.q(card, SEL.watch.cardChannelName);
      return `${titleEl ? titleEl.textContent.trim() : ""}|${nameEl ? nameEl.textContent.trim() : ""}`;
    }

    // Filtered nodes are HIDDEN via data-ytd-filtered (see filter.css), never
    // removed: removal makes YouTube's Polymer lists re-stamp the nodes and
    // the continuation loader backfill the sidebar — an endless loop.
    function hide(el) {
      el.dataset.ytdFiltered = "1";
    }

    function processSidebar() {
      const container = document.querySelector(SEL.watch.sidebarContainer);
      if (!container) return;
      for (const card of SEL.qa(container, SEL.watch.sidebarCards)) {
        // YouTube recycles DOM nodes with new content, so a processed mark
        // only counts while the content behind it is unchanged.
        const fp = cardFingerprint(card);
        if (fp !== "|" && card.dataset.ytdChecked === fp) continue;
        const resolved = resolveChannel(card);
        card.dataset.ytdChecked = fp;
        if (isSubscribed(resolved)) {
          delete card.dataset.ytdFiltered; // recycled node was hidden before
        } else {
          if (!resolved) {
            YTD.log.warn(
              `hiding unresolvable sidebar card <${card.tagName.toLowerCase()}> (fail closed)`
            );
          } else if (debugSamples < 3) {
            // A few per pass, so a mass mismatch is diagnosable from the console.
            debugSamples++;
            YTD.log.info(
              `hiding <${card.tagName.toLowerCase()}> resolved ${resolved.tier}:"${resolved.key}" — not in subscriptions`
            );
          }
          hide(card);
        }
      }
      // Stop the backfill loop: with cards filtered out, the sidebar is short
      // enough that the infinite-scroll trigger stays in view and would load
      // more (filtered) batches forever. The sidebar is capped at the
      // survivors of the initial batch instead.
      for (const cont of container.querySelectorAll(SEL.watch.sidebarContinuation)) {
        hide(cont);
      }
    }

    function processEndscreen() {
      const container = document.querySelector(SEL.endscreen.container);
      if (!container) return;
      for (const tile of container.querySelectorAll(SEL.endscreen.cards)) {
        const info = tile.querySelector(SEL.endscreen.cardInfo);
        const text = info ? info.textContent : tile.getAttribute("aria-label") || "";
        const name = text.split(SEL.endscreen.infoSeparator)[0].trim().toLowerCase();
        if (name && sets.names.has(name)) {
          delete tile.dataset.ytdFiltered;
          continue;
        }
        if (!name) YTD.log.warn("hiding unresolvable endscreen tile (fail closed)");
        hide(tile);
      }
    }

    // Shorts removal is always on, independent of filterEnabled. Static CSS
    // in shorts.css does most of it; this catches items only identifiable by
    // walking up from an href.
    function processShortsLinks() {
      for (const link of document.querySelectorAll(SEL.shortsJs.anyShortsLink)) {
        const card = link.closest(SEL.shortsJs.removableAncestors.join(","));
        if (card) hide(card);
      }
    }

    function run() {
      debugSamples = 0;
      processShortsLinks();
      if (!filterEnabled) return;
      if (!ready && !warnedEmpty) {
        warnedEmpty = true;
        YTD.log.warn(
          "filtering with no subscription cache — all sidebar/endscreen cards will be removed (fail closed)"
        );
      }
      processSidebar();
      processEndscreen();
    }

    function schedule() {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(run, C.FILTER_DEBOUNCE_MS);
    }

    // --- observers: scoped to the containers, not document.body ---

    function ensureObservers() {
      const sidebar = document.querySelector(SEL.watch.sidebarContainer);
      if (sidebar && sidebar !== observedSidebar) {
        if (sidebarObserver) sidebarObserver.disconnect();
        sidebarObserver = new MutationObserver(schedule);
        sidebarObserver.observe(sidebar, { childList: true, subtree: true });
        observedSidebar = sidebar;
        schedule();
      }
      const endscreen = document.querySelector(SEL.endscreen.container);
      if (endscreen && endscreen !== observedEndscreen) {
        if (endscreenObserver) endscreenObserver.disconnect();
        endscreenObserver = new MutationObserver(schedule);
        endscreenObserver.observe(endscreen, { childList: true, subtree: true });
        observedEndscreen = endscreen;
        schedule();
      }
      return !!(sidebar && endscreen);
    }

    // --- SELECTOR_MISS watchdog: zero matches where at least one is expected ---

    function runWatchdog() {
      for (const exp of SEL.expectations) {
        if (!exp.pathPattern.test(location.pathname)) continue;
        const root = exp.withinKey
          ? document.querySelector(SEL.get(exp.withinKey))
          : document;
        if (!root || SEL.qa(root, SEL.get(exp.key)).length === 0) {
          YTD.log.selectorMiss(exp.key, location.pathname);
        }
      }
    }

    function onNavigation() {
      schedule();
      // Containers appear late after SPA navigation: poll until both exist.
      clearInterval(observerPoll);
      let attempts = 0;
      observerPoll = setInterval(() => {
        if (ensureObservers() || ++attempts > 30) clearInterval(observerPoll);
      }, 500);
      ensureObservers();
      clearTimeout(watchdogTimer);
      watchdogTimer = setTimeout(runWatchdog, C.SELECTOR_WATCHDOG_DELAY_MS);
    }

    browser.runtime.onMessage.addListener((msg) => {
      if (
        msg &&
        (msg.type === C.MSG.SUBSCRIPTIONS_UPDATED || msg.type === C.MSG.CONFIG_UPDATED)
      ) {
        refreshData();
      }
    });

    if (isMainSite) {
      refreshData().then(() => YTD.nav.onNavigate(onNavigation));
    }

    return { refreshData };
  })();
}
