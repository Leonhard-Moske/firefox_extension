// Accrual state machine for the daily playback budget.
//
// Time accrues while AT LEAST ONE tab is playing — the union, not the sum:
// accrual derives from lastTickTs plus the playing-set's emptiness
// transitions, never from per-tab durations. Persisted on every transition
// and every 15s heartbeat, so a crash loses at most ~15s; deltas are clamped
// to 30s so sleep/suspend cannot be billed.
var YTD = globalThis.YTD || (globalThis.YTD = {});

YTD.timer = (() => {
  const C = YTD.constants;
  const S = YTD.storage;

  const playing = new Map(); // tabId → videoId|null
  let lastTickTs = null;
  let graceTabId = null; // memory-only; graceVideoId itself persists in usage
  let lastReportedTabId = null;

  // Daily reset: no scheduled alarm — checked on every accrual and on every
  // enforcement decision, which survives the browser being closed across
  // midnight.
  function checkRollover() {
    const todayKey = C.localDateKey();
    const usage = S.cache.usage;
    if (usage.dateKey === todayKey) return;
    S.appendHistory(usage.dateKey, usage.secondsToday);
    S.setUsage({ dateKey: todayKey, secondsToday: 0, graceVideoId: null });
    graceTabId = null;
    YTD.log.info(`day rolled over: ${usage.dateKey} → ${todayKey}`);
  }

  function accrue() {
    if (lastTickTs === null) return;
    const now = Date.now();
    let delta = now - lastTickTs;
    // Reset BEFORE any async work — a slow storage write must not double-count.
    lastTickTs = now;
    if (delta > C.ACCRUAL_CLAMP_MS) {
      YTD.log.warn(
        `accrual delta ${Math.round(delta / 1000)}s clamped to ${C.ACCRUAL_CLAMP_MS / 1000}s (sleep or freeze detected)`
      );
      delta = C.ACCRUAL_CLAMP_MS;
    }
    checkRollover();
    const usage = Object.assign({}, S.cache.usage);
    const before = usage.secondsToday;
    usage.secondsToday = before + Math.round(delta / 1000);
    const budgetSeconds = S.cache.config.dailyBudgetMinutes * 60;
    if (
      S.cache.config.timerEnabled &&
      usage.graceVideoId === null &&
      before < budgetSeconds &&
      usage.secondsToday >= budgetSeconds &&
      playing.size > 0
    ) {
      // Budget just ran out mid-play: the current video gets to finish.
      const entry = playing.has(lastReportedTabId)
        ? [lastReportedTabId, playing.get(lastReportedTabId)]
        : playing.entries().next().value;
      graceTabId = entry[0];
      usage.graceVideoId = entry[1] || null;
      YTD.log.info(`budget exhausted; grace video ${usage.graceVideoId} in tab ${graceTabId}`);
    }
    S.setUsage(usage);
  }

  function clearGrace() {
    graceTabId = null;
    if (S.cache.usage.graceVideoId !== null) {
      S.setUsage(Object.assign({}, S.cache.usage, { graceVideoId: null }));
    }
  }

  function stopTab(tabId) {
    if (playing.has(tabId)) {
      accrue(); // flush the partial interval first
      playing.delete(tabId);
      if (playing.size === 0) lastTickTs = null;
    }
  }

  function reportPlayback(tabId, { playing: isPlaying, videoId, reason }) {
    if (isPlaying) {
      const wasEmpty = playing.size === 0;
      playing.set(tabId, videoId || null);
      lastReportedTabId = tabId;
      if (wasEmpty) lastTickTs = Date.now();
    } else {
      stopTab(tabId);
      if (reason === "ended" && videoId && videoId === S.cache.usage.graceVideoId) {
        clearGrace();
      }
    }
  }

  function tabRemoved(tabId) {
    stopTab(tabId);
    if (tabId === graceTabId) clearGrace();
  }

  // The grace exception dies as soon as its tab navigates to anything that
  // is not the grace video.
  function handleGraceNavigation(tabId, urlString) {
    if (tabId !== graceTabId || S.cache.usage.graceVideoId === null) return;
    if (C.parseWatchId(urlString) !== S.cache.usage.graceVideoId) clearGrace();
  }

  // Startup reconciliation: re-adopt (or drop) a persisted grace video after
  // a browser/extension restart, since graceTabId did not survive.
  function adoptGraceTab(tabId) {
    graceTabId = tabId;
  }

  function isExhausted() {
    checkRollover(); // idle past midnight must unblock without any playback
    return S.cache.usage.secondsToday >= S.cache.config.dailyBudgetMinutes * 60;
  }

  function start() {
    // accrue() no-ops while nothing is playing.
    setInterval(accrue, C.HEARTBEAT_MS);
  }

  return {
    reportPlayback,
    tabRemoved,
    handleGraceNavigation,
    adoptGraceTab,
    clearGrace,
    checkRollover,
    isExhausted,
    start
  };
})();
