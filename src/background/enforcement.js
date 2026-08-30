// The single navigation rule engine. decide() is consulted by BOTH the
// blocking webRequest listener (full-page loads, typed URLs) and the
// CHECK_NAVIGATION message path (SPA navigations, which webRequest never
// sees) — one implementation, so the two paths can never disagree.
// Must stay synchronous: the webRequest listener depends on it.
var YTD = globalThis.YTD || (globalThis.YTD = {});

YTD.enforcement = (() => {
  const C = YTD.constants;
  const S = YTD.storage;

  const ALLOW = { action: "allow" };

  function redirect(target, requested) {
    if (target === requested) return ALLOW; // loop guard
    return { action: "redirect", redirectUrl: target };
  }

  function decide(urlString) {
    let url;
    try {
      url = new URL(urlString);
    } catch (e) {
      return ALLOW;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return ALLOW;

    const host = url.hostname;
    const isMain = host === "www.youtube.com" || host === "youtube.com";
    const isMusic = host === "music.youtube.com";
    if (!isMain && !isMusic) return ALLOW;

    // 1. Home / trending → subscriptions feed (filter feature, main site
    //    only — the subscriptions feed is YouTube's own correctly-populated
    //    chronological list and needs no filtering).
    if (
      S.cache.config.filterEnabled &&
      isMain &&
      (url.pathname === "/" || url.pathname === "/feed/trending")
    ) {
      return redirect(C.URLS.SUBS_FEED, urlString);
    }

    // 2. /shorts/ID → normal watch page (always on, independent of
    //    filterEnabled). The rewritten /watch URL is re-evaluated by rule 3
    //    on its follow-up request.
    const shortsId = C.parseShortsId(urlString);
    if (shortsId) {
      return redirect(C.URLS.WATCH_BASE + shortsId, urlString);
    }

    // 3. Budget exhausted → block /watch on both www and music, except the
    //    grace video (the one that was mid-play at exhaustion). Everything
    //    else — feeds, channels, search, playlists — stays reachable.
    if (
      S.cache.config.timerEnabled &&
      url.pathname === "/watch" &&
      YTD.timer.isExhausted()
    ) {
      const videoId = url.searchParams.get("v");
      if (!videoId || videoId !== S.cache.usage.graceVideoId) {
        return redirect(browser.runtime.getURL("src/pages/blocked.html"), urlString);
      }
    }

    return ALLOW;
  }

  return { decide };
})();
