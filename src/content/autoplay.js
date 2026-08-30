// Disables autoplay-next by flipping YouTube's own autonav toggle in the
// player controls — that persists in YouTube's settings, so after one click
// this becomes a no-op. A navigation-intercept fallback for video end exists
// behind AUTOPLAY_NAV_FALLBACK (off: redirecting after an autonav jump is
// hard to distinguish from a user click).
var YTD = globalThis.YTD || (globalThis.YTD = {});

if (!YTD.autoplay) {
  YTD.autoplay = (() => {
    const C = YTD.constants;
    const SEL = YTD.selectors;

    let enabled = false;
    let poll = null;

    async function refreshConfig() {
      try {
        const data = await browser.runtime.sendMessage({ type: C.MSG.GET_FILTER_DATA });
        if (data) enabled = data.filterEnabled;
      } catch (e) {
        /* background mid-reload */
      }
    }

    function disableAutonav() {
      clearInterval(poll);
      if (!enabled || location.pathname !== "/watch") return;
      const deadline = Date.now() + C.AUTOPLAY_POLL_TIMEOUT_MS;
      poll = setInterval(() => {
        const toggle = SEL.q(document, SEL.player.autonavToggle);
        if (toggle) {
          clearInterval(poll);
          const button = toggle.closest("button") || toggle;
          const pressed =
            toggle.getAttribute("aria-checked") === "true" ||
            button.getAttribute("aria-checked") === "true";
          if (pressed) {
            button.click();
            YTD.log.info("autoplay-next was on; turned it off");
          }
        } else if (Date.now() > deadline) {
          clearInterval(poll);
          YTD.log.selectorMiss("player.autonavToggle", location.pathname);
        }
      }, C.AUTOPLAY_POLL_MS);
    }

    browser.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === C.MSG.CONFIG_UPDATED) refreshConfig();
    });

    if (location.hostname === "www.youtube.com") {
      refreshConfig().then(() => YTD.nav.onNavigate(disableAutonav));
    }

    return {};
  })();
}
