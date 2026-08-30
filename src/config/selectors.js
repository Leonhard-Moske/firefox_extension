// ALL YouTube DOM selectors, element names, and attribute strings live here —
// nowhere else (spec hard rule). The one sanctioned exception is
// src/styles/shorts.css, which cannot read JS; keep the two files
// cross-referenced when YouTube's DOM changes.
//
// Values are either a selector string or an array of strings tried in order —
// arrays cover YouTube's ongoing migration from ytd-* custom elements to
// yt-lockup-view-model.
//
// These started from the spec's §4.8 hints and must be verified against the
// live DOM; SELECTOR_MISS console warnings point at entries that went stale.
var YTD = globalThis.YTD || (globalThis.YTD = {});

if (!YTD.selectors) {
  YTD.selectors = {
    watch: {
      sidebarContainer: "ytd-watch-next-secondary-results-renderer",
      sidebarCards: [
        "ytd-compact-video-renderer",
        "yt-lockup-view-model",
        "ytd-compact-radio-renderer",
        "ytd-compact-playlist-renderer",
        "ytd-compact-movie-renderer"
      ],
      cardChannelLink:
        'a[href^="/@"], a[href^="/channel/"], a[href*="youtube.com/@"], a[href*="youtube.com/channel/"]',
      // Ordered newest-first: YouTube moved from ytd-* elements over
      // yt-lockup-view-model-wiz__* BEM classes to camelCase utility classes
      // (ytLockupViewModel*); several generations may coexist.
      cardChannelName: [
        ".ytContentMetadataViewModelMetadataRow .ytContentMetadataViewModelMetadataText",
        "yt-content-metadata-view-model span[role='text']",
        "ytd-channel-name #text",
        ".yt-lockup-metadata-view-model-wiz__metadata-row span",
        ".yt-lockup-metadata-view-model__metadata-row span",
        ".yt-content-metadata-view-model-wiz__metadata-row span",
        ".yt-content-metadata-view-model__metadata-row span"
      ],
      cardTitle: [
        ".ytLockupMetadataViewModelTitle",
        "#video-title",
        ".yt-lockup-metadata-view-model-wiz__title",
        ".yt-lockup-metadata-view-model__title"
      ],
      // The infinite-scroll trigger at the bottom of the sidebar. Hidden
      // after filtering: a filtered (shorter) sidebar keeps this trigger in
      // view, so YouTube would otherwise backfill it endlessly.
      sidebarContinuation: "ytd-continuation-item-renderer"
    },

    endscreen: {
      container: ".ytp-endscreen-content",
      cards: ".ytp-videowall-still",
      // Text like "Channel Name • 1.2M views"; split on the bullet.
      cardInfo: ".ytp-videowall-still-info-author",
      infoSeparator: "•"
    },

    player: {
      mainVideo: [
        "#movie_player video.html5-main-video",
        "video.html5-main-video",
        "#movie_player video"
      ],
      // aria-checked on this element (or its closest button) reflects state.
      autonavToggle: ".ytp-autonav-toggle-button"
    },

    // JS fallback for Shorts items only distinguishable by href; the static
    // CSS in shorts.css handles everything it can without JS.
    shortsJs: {
      anyShortsLink: 'a[href^="/shorts/"]',
      removableAncestors: [
        "ytd-video-renderer",
        "ytd-rich-item-renderer",
        "ytd-grid-video-renderer",
        "ytd-compact-video-renderer",
        "yt-lockup-view-model"
      ]
    },

    // Structural hints for walking ytInitialData on /feed/channels.
    scrape: {
      markerPrefixes: ["var ytInitialData = ", 'window["ytInitialData"] = '],
      channelRendererKey: "channelRenderer",
      channelIdPattern: /^UC[0-9A-Za-z_-]{22}$/,
      continuationKey: "continuationItemRenderer"
    },

    // SELECTOR_MISS watchdog: on pages matching pathPattern, `key` is expected
    // to match at least one element. Zero matches → loud console warning.
    expectations: [
      { pathPattern: /^\/watch/, key: "watch.sidebarContainer" },
      { pathPattern: /^\/watch/, key: "watch.sidebarCards", withinKey: "watch.sidebarContainer" },
      // Inner card anatomy: cards can be found while their title/channel
      // markup went stale — that silently fail-closes the whole sidebar, so
      // it must be loud.
      { pathPattern: /^\/watch/, key: "watch.cardTitle", withinKey: "watch.sidebarContainer" },
      { pathPattern: /^\/watch/, key: "watch.cardChannelName", withinKey: "watch.sidebarContainer" },
      { pathPattern: /^\/watch/, key: "player.mainVideo" }
    ]
  };

  // Resolve a dotted key like "watch.sidebarCards" to its selector value.
  YTD.selectors.get = (key) =>
    key.split(".").reduce((obj, part) => (obj ? obj[part] : undefined), YTD.selectors);

  // querySelector over string-or-array: first form that matches wins.
  YTD.selectors.q = (root, sel) => {
    for (const s of [].concat(sel)) {
      const el = root.querySelector(s);
      if (el) return el;
    }
    return null;
  };

  // querySelectorAll union over string-or-array, deduplicated.
  YTD.selectors.qa = (root, sel) => {
    const out = [];
    const seen = new Set();
    for (const s of [].concat(sel)) {
      for (const el of root.querySelectorAll(s)) {
        if (!seen.has(el)) {
          seen.add(el);
          out.push(el);
        }
      }
    }
    return out;
  };
}
