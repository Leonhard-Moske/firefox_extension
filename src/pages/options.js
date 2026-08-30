// Options page. Never writes storage directly — all state changes go through
// runtime messages to the background page (single-writer rule).
(() => {
  const C = globalThis.YTD.constants;
  const $ = (id) => document.getElementById(id);

  async function render() {
    const state = await browser.runtime.sendMessage({ type: C.MSG.GET_STATE });
    $("filter-enabled").checked = state.config.filterEnabled;
    $("timer-enabled").checked = state.config.timerEnabled;
    $("budget").value = state.config.dailyBudgetMinutes;

    const errBox = $("subs-error");
    if (state.subsError) {
      errBox.hidden = false;
      errBox.textContent =
        `Subscription refresh failed on ${new Date(state.subsError.at).toLocaleString()}: ` +
        `${state.subsError.message} — the previous subscription list is still in use.`;
    } else {
      errBox.hidden = true;
    }

    $("subs-status").textContent = state.subscriptions
      ? `${state.subscriptions.count} channels, last fetched ${new Date(state.subscriptions.fetchedAt).toLocaleString()}`
      : "No subscription list fetched yet.";

    $("usage-today").textContent =
      `Today (${state.usage.dateKey}): ${fmt(state.usage.secondsToday)} of ${state.config.dailyBudgetMinutes} min`;
    const table = $("history");
    table.textContent = "";
    const days = Object.keys(state.history).sort().reverse().slice(0, 14);
    for (const day of days) {
      const row = table.insertRow();
      row.insertCell().textContent = day;
      row.insertCell().textContent = fmt(state.history[day]);
    }
  }

  function fmt(totalSeconds) {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    return h > 0 ? `${h}h ${m}min` : `${m}min`;
  }

  function setConfig(patch) {
    return browser.runtime.sendMessage({ type: C.MSG.SET_CONFIG, patch });
  }

  $("filter-enabled").addEventListener("change", (e) =>
    setConfig({ filterEnabled: e.target.checked })
  );
  $("timer-enabled").addEventListener("change", (e) =>
    setConfig({ timerEnabled: e.target.checked })
  );
  $("budget").addEventListener("change", (e) => {
    const minutes = Math.max(1, Math.min(1440, Number(e.target.value) || 1));
    e.target.value = minutes;
    setConfig({ dailyBudgetMinutes: minutes });
  });

  $("refresh-subs").addEventListener("click", async (e) => {
    e.target.disabled = true;
    e.target.textContent = "Refreshing…";
    try {
      await browser.runtime.sendMessage({ type: C.MSG.REFRESH_SUBSCRIPTIONS });
    } finally {
      e.target.disabled = false;
      e.target.textContent = "Refresh subscriptions now";
      render();
    }
  });

  $("export").addEventListener("click", async () => {
    const state = await browser.runtime.sendMessage({ type: C.MSG.GET_STATE });
    const blob = new Blob(
      [JSON.stringify({ usage: state.usage, history: state.history }, null, 2)],
      { type: "application/json" }
    );
    await browser.downloads.download({
      url: URL.createObjectURL(blob),
      filename: "youtube-discipline-usage.json",
      saveAs: true
    });
  });

  // Live refresh while the page is open (the background persists usage on
  // every heartbeat, so this doubles as a visible accrual counter).
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local") render();
  });

  render();
})();
