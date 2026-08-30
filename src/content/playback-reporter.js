// Reports play/pause/ended/emptied of the MAIN player video element to the
// background page. Scoped to the main player so hover previews don't count;
// third-party embeds never run this at all (all_frames is false). On attach
// to an already-playing video it sends reason:"initial" — that is what lets
// a tab that was playing before an extension restart be picked up again.
var YTD = globalThis.YTD || (globalThis.YTD = {});

if (!YTD.reporter) {
  YTD.reporter = (() => {
    const C = YTD.constants;
    const SEL = YTD.selectors;
    const attached = new WeakSet();
    let findTimer = null;

    function send(playing, reason) {
      const msg = {
        type: C.MSG.PLAYBACK_STATE,
        playing,
        videoId: C.parseWatchId(location.href),
        reason
      };
      browser.runtime.sendMessage(msg).catch(() => {
        // One retry: the background may be mid-reload.
        setTimeout(() => browser.runtime.sendMessage(msg).catch(() => {}), 1000);
      });
    }

    function attach(video) {
      if (attached.has(video)) return;
      attached.add(video);
      video.addEventListener("play", () => send(true, "play"));
      video.addEventListener("playing", () => send(true, "play"));
      video.addEventListener("pause", () => send(false, "pause"));
      video.addEventListener("ended", () => send(false, "ended"));
      video.addEventListener("emptied", () => send(false, "emptied"));
      if (!video.paused && !video.ended && video.readyState > 2) {
        send(true, "initial");
      }
    }

    function findAndAttach() {
      const video = SEL.q(document, SEL.player.mainVideo);
      if (video) attach(video);
      return !!video;
    }

    // Retry until the player exists; re-resolve after every SPA navigation
    // (YouTube usually reuses the element — attach() is idempotent).
    function ensure() {
      if (findAndAttach()) return;
      if (findTimer) return;
      findTimer = setInterval(() => {
        if (findAndAttach()) {
          clearInterval(findTimer);
          findTimer = null;
        }
      }, 1000);
    }

    YTD.nav.onNavigate(ensure);
    return { ensure };
  })();
}
