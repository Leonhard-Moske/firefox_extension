// Runs at document_start. Belt-and-suspenders behind the webRequest
// /shorts/ → /watch rewrite: covers e.g. restored-session tabs where the
// webRequest listener was not yet registered. In-page transitions to
// /shorts/ are handled by the rule engine via CHECK_NAVIGATION.
var YTD = globalThis.YTD || (globalThis.YTD = {});

if (!YTD.shortsRewrite) {
  YTD.shortsRewrite = true;
  // Marks this tab so the background's startup re-injection skips it.
  window.__ytdInjected = true;
  (() => {
    const id = YTD.constants.parseShortsId(location.href);
    if (id) location.replace("/watch?v=" + id);
  })();
}
