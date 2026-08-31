# YouTube Discipline

Firefox extension: subscription-only YouTube recommendations, no Shorts, and a
daily playback time budget. See `youtube-discipline-spec.md` for the full
behavior specification.

## Development

```sh
npm install
npm start            # web-ext run — temporary profile, auto-reloads on change
npm run lint         # web-ext lint --self-hosted
```

The temporary profile is discarded on exit, so you must sign in to YouTube and
hit "Refresh subscriptions now" in the options page each session. Use
`npx web-ext run --keep-profile-changes --profile-path=./devprofile` to keep it.

## Installing into your everyday Firefox

Release Firefox only installs signed extensions. Signing is free and, for
unlisted (self-distributed) add-ons, automatic — no review queue.

1. **Get AMO API credentials** (once): sign in at
   <https://addons.mozilla.org> → Developer Hub → Tools → **Manage API Keys**.
   Note the JWT issuer and secret; the secret is shown only once.

2. **Sign** — bump `version` in `manifest.json` first if this is not the first
   build (AMO consumes version numbers permanently, even for failed uploads):

   ```sh
   export WEB_EXT_API_KEY='user:12345678:123'      # the JWT issuer
   export WEB_EXT_API_SECRET='...'                 # the JWT secret
   npm run sign
   ```

   The signed `.xpi` lands in `web-ext-artifacts/`.

3. **Install**: open Firefox → `about:addons` → gear icon →
   **Install Add-on From File…** → pick the signed `.xpi`. (Dragging the file
   into a Firefox window works too.)

4. **After installing**:
   - `about:addons` → YouTube Discipline → Details → **Run in Private Windows:
     Allow**, if private windows should also be covered. Firefox requires this
     to be granted by hand; an extension cannot default it on.
   - Open **Preferences** to set the daily budget and confirm the subscription
     count is non-zero (click "Refresh subscriptions now" while signed in to
     YouTube if it is not).

### Updating

There is no `update_url`, so updates are manual: bump `version`, run
`npm run sign` again, and install the new `.xpi` over the old one. Settings and
usage history survive the upgrade.

### Testing without signing

`about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → pick
`manifest.json`. Installs into the running profile but is removed on restart.

## Layout

```
manifest.json
src/
  background/    storage, subscription scrape, timer, enforcement, composition root
  content/       DOM filter, shorts rewrite, playback reporter, autoplay, SPA navigation
  config/        constants.js, selectors.js  ← every YouTube selector lives here
  pages/         options and blocked pages
  styles/        shorts.css (static hiding), filter.css (own marker attribute)
```

When YouTube changes its DOM, the console logs `SELECTOR_MISS <key>`; the fix
belongs in `src/config/selectors.js` (or `src/styles/shorts.css`, the one
sanctioned exception, since CSS cannot read JS).
