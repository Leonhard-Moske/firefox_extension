// Shown when the daily budget is spent. Displays exactly three things: time
// used, the budget, and time remaining until local midnight. No dismiss, no
// override (spec §5.5).
(() => {
  const C = globalThis.YTD.constants;

  function fmt(totalSeconds) {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    return h > 0 ? `${h}h ${m}min` : `${m}min`;
  }

  function untilMidnight() {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return Math.max(0, Math.round((midnight - now) / 1000));
  }

  async function main() {
    const state = await browser.runtime.sendMessage({ type: C.MSG.GET_STATE });
    document.getElementById("usage").textContent =
      `Watched ${fmt(state.usage.secondsToday)} of your ${state.config.dailyBudgetMinutes} minute budget today.`;
    const resetEl = document.getElementById("reset");
    const tick = () => {
      resetEl.textContent = `Resets in ${fmt(untilMidnight())}, at midnight.`;
    };
    tick();
    setInterval(tick, 30000);
  }

  main();
})();
