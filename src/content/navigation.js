// SPA navigation plumbing for all other content modules. webRequest cannot
// see YouTube's in-page navigations (they are XHRs, not main_frame
// requests), so every URL change is reported to the background rule engine
// via CHECK_NAVIGATION, and its verdict applied here.
var YTD = globalThis.YTD || (globalThis.YTD = {});

if (!YTD.nav) {
  YTD.nav = (() => {
    const C = YTD.constants;
    const callbacks = [];
    let lastHref = null;

    // Registering also fires the callback once for the current page, so all
    // modules initialize through the same path regardless of load order.
    function onNavigate(cb) {
      callbacks.push(cb);
      try {
        cb(location.href);
      } catch (e) {
        YTD.log.warn("nav callback failed:", e);
      }
    }

    async function handleUrlChange() {
      if (location.href === lastHref) return;
      lastHref = location.href;
      let decision = null;
      try {
        decision = await browser.runtime.sendMessage({
          type: C.MSG.CHECK_NAVIGATION,
          url: location.href
        });
      } catch (e) {
        // Background unavailable (extension mid-reload); fail open.
      }
      if (decision && decision.action === "redirect") {
        location.replace(decision.redirectUrl);
        return;
      }
      for (const cb of callbacks) {
        try {
          cb(location.href);
        } catch (e) {
          YTD.log.warn("nav callback failed:", e);
        }
      }
    }

    // YouTube's SPA fires this on every in-page navigation. The poll below is
    // the safety net for music.youtube.com and any future event rename.
    document.addEventListener("yt-navigate-finish", () => handleUrlChange());
    setInterval(handleUrlChange, C.NAV_POLL_MS);
    handleUrlChange();

    return { onNavigate };
  })();
}
