# Pulse Playground (MVP Framework)

A zero-dependency interactive web framework inspired by audiovisual toy sites.

## Included

- No visible UI text/buttons, full-screen interactive stage.
- First click/tap/key press automatically unlocks audio.
- Click/drag/tap + keyboard triggers.
- Built-in feedback delay and simple backtrack pulse.
- Full-screen canvas visuals.
- Mobile + desktop responsive layout.

## Run locally

Because this project uses ES modules, run with a local static server:

```bash
cd /Users/hatakawa/workspace/Tapporia
python3 -m http.server 5173
```

Then open `http://localhost:5173`.

## Structure

- `/Users/hatakawa/workspace/Tapporia/index.html` - UI shell.
- `/Users/hatakawa/workspace/Tapporia/styles.css` - visual style and layout.
- `/Users/hatakawa/workspace/Tapporia/app.js` - audio engine, interaction loop, visual render loop.
- `/Users/hatakawa/workspace/Tapporia/assets/audio/` - put your licensed audio assets here.
- Backtrack file in use: `/Users/hatakawa/workspace/Tapporia/assets/audio/backtrack.wav` (replace this file to change background track).

## Next step (replace synth with real samples)

In `app.js`, replace `triggerTone()` with a sample player based on `AudioBufferSourceNode` and a key-to-file map, for example:

```js
const sampleMap = {
  A: "assets/audio/kick.wav",
  S: "assets/audio/snare.wav",
};
```

Then preload those files and trigger them on key/pointer actions.

## Cloudflare Pages release checklist

### Done in repo

- Added favicon to avoid missing icon requests: `/Users/hatakawa/workspace/Tapporia/favicon.svg`
- Added Cloudflare Pages headers config: `/Users/hatakawa/workspace/Tapporia/_headers`
- Added cache policy:
  - HTML no-cache
  - JS/CSS/favicon/audio immutable long cache
- Added security headers:
  - `X-Content-Type-Options`
  - `Referrer-Policy`
  - `Permissions-Policy`
  - `Content-Security-Policy`

### Publish steps on Cloudflare Pages

1. Push this repo to GitHub.
2. Cloudflare Dashboard -> `Workers & Pages` -> `Create` -> `Pages` -> `Connect to Git`.
3. Select this repository.
4. Build settings:
   - Framework preset: `None`
   - Build command: leave empty
   - Build output directory: `/`
5. Deploy.
6. Add custom domain in Pages settings and enable `Always Use HTTPS`.
7. If you need `www` + apex canonical redirect, set it in Cloudflare DNS/Page Rules after domain is connected.

### Post-deploy verification

1. Open deployed URL and verify:
   - audio unlock on first gesture
   - drag interaction and visual effects
   - backtrack toggle and mute button
2. DevTools -> Network:
   - `/index.html` is `no-cache`
   - `/assets/audio/*.wav` is long-cache immutable
3. DevTools -> Console:
   - no 404/JS errors
4. Test on iOS Safari + Android Chrome.
