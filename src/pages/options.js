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

  render();
})();
