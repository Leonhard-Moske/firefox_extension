# YouTube Discipline — Firefox Extension Implementation Spec

Target: Firefox, Manifest V2, self-distributed via AMO unlisted signing.
Single extension, two independently toggleable features, one options page.
Two feature branches (`feature/filter`, `feature/timer`) merging into `main`.

---

## 0. Goals and non-goals

**Goals**

- Remove algorithmic recommendation surfaces from YouTube, leaving only content from subscribed channels.
- Remove Shorts entirely.
- Enforce a daily time budget on video playback.

**Non-goals — do not build these**

- No injection of substitute/replacement videos. Filtered cards are removed and the layout reflows.
- No filtering of search results by subscription status. Search is intentional navigation and stays intact.
- No filtering of channel pages or the subscriptions feed.
- No override, snooze, or temporary-disable mechanism for the timer.
- No warning banner before the budget is exhausted.
- No Chrome support. Do not add MV3 compatibility shims.
- No YouTube Data API, no OAuth, no API keys.

---

## 1. Project layout

```
youtube-discipline/
  manifest.json
  src/
    background/
      index.js            # background page entry
      timer.js            # accrual state machine
      subscriptions.js    # scrape + cache
      storage.js          # typed wrappers over browser.storage.local
      enforcement.js      # webRequest blocking when budget spent
    content/
      filter.js           # DOM filtering (watch sidebar, endscreen)
      shorts.js           # /shorts/ URL rewrite
      autoplay.js         # autoplay-next disable
      playback-reporter.js# reports play/pause/ended to background
      navigation.js       # SPA navigation event plumbing
    styles/
      shorts.css          # static CSS hiding, injected as content stylesheet
    config/
      selectors.js        # ALL YouTube selectors live here, nowhere else
      constants.js
    pages/
      options.html / options.js
      blocked.html / blocked.js   # shown when budget is spent
  package.json            # web-ext as devDependency
```

**Hard rule:** every YouTube DOM selector, element name, and attribute string lives in `src/config/selectors.js`. No selector literals anywhere else in the codebase. When YouTube changes, exactly one file needs editing.

---

## 2. Manifest

MV2. Required keys:

- `manifest_version: 2`
- `browser_specific_settings.gecko.id` — a stable ID, e.g. `youtube-discipline@leonhard`. Required for signing; never change it after the first signed build.
- `version` — semver, strictly monotonically increasing. AMO consumes version numbers; a rejected or abandoned upload burns that number permanently.

Permissions:

- `storage`
- `webRequest`, `webRequestBlocking` — for enforcement redirects
- `tabs` — to track which tabs have playing video
- `*://*.youtube.com/*`
- `alarms` — for the periodic subscription refresh only

Background: `"background": { "scripts": [...], "persistent": true }`. The persistent background page is the entire reason for choosing MV2; do not make it non-persistent.

Content scripts: match `*://www.youtube.com/*` and `*://music.youtube.com/*`. Use `run_at: "document_start"` for `shorts.js` and the CSS (minimizes flash), `document_idle` for the rest.

---

## 3. Storage schema

Single store, `browser.storage.local`. Keys:

```js
"config": {
  filterEnabled: true,
  timerEnabled: true,
  dailyBudgetMinutes: 45,
  subscriptionRefreshDays: 7
}

"subscriptions": {
  fetchedAt: 1735689600000,
  channels: [
    { id: "UCxxxxxxxxxxxxxxxxxxxxxx", handle: "@somehandle", name: "Display Name" }
  ]
}

"usage": {
  dateKey: "2026-08-30",        // local date, YYYY-MM-DD
  secondsToday: 1832,
  graceVideoId: "dQw4w9WgXcQ"   // null unless a video was mid-play at exhaustion
}

"history": {
  "2026-08-29": 2701,
  "2026-08-28": 410
}
```

`history` is capped at 90 entries; oldest pruned on rollover. The options page gets an "Export JSON" button using `browser.downloads.download` on a blob — this is the only file-writing capability available, and it is manual.

---

## 4. Branch A — the filter

### 4.1 Subscription scrape

- Triggered on: first run, manual button in options, and an `alarms` job checking whether `fetchedAt` is older than `subscriptionRefreshDays`.
- Method: background page fetches `https://www.youtube.com/feed/channels` with credentials, parses the returned HTML for the embedded `ytInitialData` JSON blob, walks it for the subscription list.
- Extract **both** the `UC…` channel ID and the `@handle` for each entry. Store both. Canonical key is the `UC…` ID; the handle is a fallback matcher.
- **Requires the user to be signed in to YouTube in this profile.** If the scrape returns no channels, do not silently write an empty list — keep the previous cache, set an error flag, and surface it in the options page. An empty subscription list combined with fail-closed filtering would blank the entire site.
- Parsing `ytInitialData` is schema-fragile. Write the walk defensively: search for the subscription section by structural shape rather than a fixed key path, and log loudly on failure.

### 4.2 Home redirect

Any navigation to `youtube.com/` or `youtube.com/feed/trending` redirects to `youtube.com/feed/subscriptions`. Implement in `webRequest.onBeforeRequest` for `main_frame`, and additionally handle SPA navigation (clicking the YouTube logo) via the `yt-navigate-finish` event.

This is deliberate: the subscriptions feed is YouTube's own correctly-populated chronological list of subscribed content, so it needs no filtering and does not suffer the sparse-infinite-scroll problem.

### 4.3 Subscription filtering — scope

Applies to exactly two surfaces:

1. **Watch page sidebar** (the "Up next" / related column)
2. **End-screen video wall** (the grid overlaid at video end)

For each candidate card: resolve its channel link href, canonicalize to a `UC…` ID (or handle if no ID is present), test membership in the cached subscription set. If not a member, remove the node from the DOM.

**Fail closed:** if the channel cannot be resolved from a card — missing link, unexpected structure, unknown card type — remove the card. Log a warning to the console including the card's tag name so breakage is diagnosable.

Additionally: if a selector in `selectors.js` matches zero elements on a page where it is expected to match at least one, log a distinct `SELECTOR_MISS` warning. This is the early-warning system for YouTube redesigns.

### 4.4 Re-render handling

YouTube recycles DOM nodes and re-populates the sidebar on navigation. Use a `MutationObserver` scoped to the sidebar container (not `document.body`), debounced ~100ms, plus a re-run on `yt-navigate-finish`. Mark processed nodes with a data attribute, but re-verify marked nodes periodically since YouTube reuses node objects with new content.

### 4.5 Shorts removal

Always on, all surfaces, **including search results**. This is the one place where search is not exempt — the search exemption applies only to the subscription filter.

Handled by static CSS in `shorts.css` wherever possible (no JS, no flash), covering:

- Shorts shelves in the home/subscriptions feed
- Shorts entry in the left navigation guide
- Individual Shorts cards in search results and elsewhere
- Shorts tab on channel pages

Where a Shorts item is only distinguishable by inspecting its href, fall back to the JS filter path.

### 4.6 Shorts URL rewrite

Navigating to `youtube.com/shorts/VIDEO_ID` rewrites to `youtube.com/watch?v=VIDEO_ID`, so the video plays in the normal player without the vertical scroll feed. Handle in `webRequest.onBeforeRequest` for direct navigation and on `yt-navigate-finish` for in-page transitions.

### 4.7 Autoplay-next

Disable autoplay of the next video. Preferred approach: toggle YouTube's own autoplay switch in the player controls if present, since that persists in YouTube's own settings. Fall back to intercepting the navigation on video end. Verify against the current player DOM.

### 4.8 Selector starting points

The following were current at time of writing but **must be verified against the live DOM before use** — treat them as hints, not truth:

- Watch sidebar container: `ytd-watch-next-secondary-results-renderer`
- Sidebar cards: `ytd-compact-video-renderer`, and the newer `yt-lockup-view-model`
- End screen: `.ytp-endscreen-content`
- Shorts shelves: `ytd-rich-shelf-renderer[is-shorts]`, `ytd-reel-shelf-renderer`
- Guide entries: `ytd-guide-entry-renderer`
- Search result items: `ytd-video-renderer`

Instruct the implementing agent to inspect the live page and correct these rather than assuming.

---

## 5. Branch B — the timer

### 5.1 What counts

Any tab with an actively playing `<video>` element on `youtube.com` or `music.youtube.com`. Focus-independent — a background tab playing audio counts. Music counts.

Third-party embeds on non-YouTube sites are ignored entirely: not counted, not blocked.

Time accrues while **at least one** such tab is playing. Two tabs playing simultaneously accrue at 1× not 2× — the union, not the sum.

### 5.2 Accrual mechanism

`playback-reporter.js` attaches to the `<video>` element and messages the background page on `play`, `pause`, `ended`, and `emptied`. The background page also listens to `tabs.onRemoved` and clears that tab from the playing set.

Background maintains `Set<tabId>` of playing tabs.

- On the set going empty→non-empty: record `lastTickTs = Date.now()`.
- On the set going non-empty→empty: accrue `Date.now() - lastTickTs`, clear `lastTickTs`.
- While non-empty: a 15-second heartbeat accrues the delta and resets `lastTickTs`.

**Sleep/suspend clamp:** never accrue a delta larger than `2 × heartbeat` (30s). A larger delta means the machine slept or the browser was frozen; credit 30s at most and log it. Do not use a naive `setInterval` accumulator.

Persist `usage` to storage on every state transition and on every heartbeat. This is what makes a browser crash lose at most 15 seconds.

The content script must also send a "still playing" state on load, so that a tab already playing when the extension restarts is picked up.

### 5.3 Daily reset

No scheduled alarm. On every accrual, compute the current local date key. If it differs from `usage.dateKey`, roll over first: write `secondsToday` into `history[oldDateKey]`, reset `secondsToday` to 0, clear `graceVideoId`, update `dateKey`. This survives the browser being closed across midnight.

A video playing across the rollover boundary is simply unaffected; no special handling.

### 5.4 Enforcement

When `secondsToday >= dailyBudgetMinutes * 60`:

- The currently-playing video finishes. Record its video ID as `graceVideoId` at the moment of exhaustion.
- Navigation to any `youtube.com/watch?v=X` or `music.youtube.com/watch?v=X` where `X !== graceVideoId` redirects to the bundled `blocked.html`.
- Once the grace video ends or its tab navigates away, `graceVideoId` is cleared and no further playback is possible until reset.
- **The rest of YouTube stays reachable.** The subscriptions feed, channel pages, comments, search, playlists all work. Only `/watch` is blocked.

Music is blocked on the same terms. Rationale: it counts against the budget, so exempting it from enforcement would make the budget spendable with no consequence. This is a one-line change if the behavior proves annoying.

`blocked.html` displays: time used today, the budget, and time remaining until local midnight. Nothing else — no dismiss button, no override.

Implement the block in `webRequest.onBeforeRequest` (`main_frame`) so that typing a URL directly is caught, plus a `yt-navigate-finish` handler for in-page navigation, which webRequest will not see.

### 5.5 No override

There is no bypass, no snooze, no "just five more minutes". Disabling the extension in `about:addons` is the only exit and that is intentionally the full cost.

---

## 6. Options page

Minimal. Controls:

- Toggle: filter enabled
- Toggle: timer enabled
- Number input: daily budget in minutes
- Button: refresh subscriptions now (with last-fetched timestamp and channel count displayed)
- Button: export usage JSON
- Read-only: today's usage, and the last 14 days from `history`

If the last subscription scrape failed, show a prominent error here.

---

## 7. Development and distribution workflow

Development loop — no signing, no `about:config` changes:

```
npm install --save-dev web-ext
npx web-ext run          # temp profile, auto-reload on change
npx web-ext lint --self-hosted
```

Milestone builds:

```
npx web-ext build
npx web-ext sign --channel=unlisted \
  --api-key=$AMO_JWT_ISSUER --api-secret=$AMO_JWT_SECRET
```

Credentials come from the AMO account settings page. The returned signed `.xpi` installs into normal release Firefox. Bump `version` before every sign — AMO permanently consumes version numbers.

No `update_url`. Updates are installed manually by signing and reinstalling.

---

## 8. Test checklist

Filter:

- Home URL redirects to subscriptions feed; clicking the YouTube logo also redirects.
- Watch sidebar contains only subscribed channels.
- End-screen wall contains only subscribed channels.
- Search results are unfiltered by subscription, but contain no Shorts.
- `/shorts/ID` lands on `/watch?v=ID` and plays normally.
- Shorts shelves absent from subscriptions feed; Shorts entry absent from left guide.
- Autoplay does not advance to a next video.
- With the subscription cache deliberately emptied, the sidebar goes blank rather than unfiltered (fail-closed verification).
- Console shows `SELECTOR_MISS` when a selector is deliberately broken.

Timer:

- Two tabs playing simultaneously accrue at 1×.
- Pausing stops accrual; resuming restarts it.
- Closing a playing tab stops accrual.
- Suspending the laptop for an hour mid-playback adds at most 30s.
- Restarting Firefox mid-playback loses at most ~15s and resumes correctly.
- Crossing local midnight rolls the counter and writes to `history`.
- At budget exhaustion: current video continues, a new `/watch` URL redirects to `blocked.html`, the subscriptions feed still loads.
- Typing a `/watch` URL directly into the address bar is blocked.
- `music.youtube.com` both accrues time and is blocked when exhausted.
- An embedded YouTube player on a third-party site neither accrues nor blocks.

---

## 9. Known fragility

Ranked by likelihood of breaking:

1. `ytInitialData` schema walk for the subscription scrape — no stable contract.
2. Sidebar and end-screen card selectors — YouTube is mid-migration from `ytd-*` custom elements to `yt-lockup-view-model`, so both forms may appear.
3. Autoplay toggle location in the player DOM.
4. Shorts shelf attributes.

The `SELECTOR_MISS` logging and the single-file selector config exist specifically so that the repair for any of these is a small, localized edit.
