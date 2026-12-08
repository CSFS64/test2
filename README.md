# Kalyna Battle Map

Static Leaflet map. History and GeoJSON remain in `data/`.

## Develop
- `npm install`
- `npm run build:glass` builds the optional WebGL enhancement into `assets/glass-bundle.js`.
- `npm run check` checks syntax and date index.
- Serve the repository root through a local HTTP server (e.g. `python -m http.server 8000`).

CSS glass is the first-paint and no-WebGL fallback. The WebGL adapter uses the original upstream GlassLayer, engine and DOM snapshot from bilalgursen/liquid-glass, pinned to 868fd3a1a9a08cc51ad6b99545fc81614a2ce131; see glass/vendor/LICENSE. Native Leaflet, native inputs and existing handlers are preserved. Only the local drawing annotation is retained; public Map Note and its admin page are removed. The separate external Worker is not part of this repository.

When adding a historical snapshot, run `npm run update:dates` and commit `data/available-dates.json` alongside it. Existing latest.json semantics remain unchanged.

Do not merge to main until browser testing of map navigation, drawing, mobile layout, embedding, export and WebGL fallback is complete.

## Mobile
On touch screens use the bottom glass dock; short landscape windows use a side dock. Drawing has an explicit Move/Draw mode so ordinary map gestures do not create strokes. The legacy release is preserved in backup/production-pre-liquid-glass-2026-12-08.

## V9 upstream popup motion
The original MIT GlassPopup source (pinned 868fd3a1a9a08cc51ad6b99545fc81614a2ce131) is vendored. The only vendor change exposes the grow spring's settled state for the existing serial panel controller. The original geometry, easing and WebGL rendering are used; no whole-panel scale animation. Real DOM content stays in place and unsupported WebGL uses a short opacity fallback.

V9.1: the upstream analytic grow spring uses elapsed time even when map rendering drops frames; native completion requires an actual rendered canvas. Startup waits briefly for the deferred bundle and records distinct fallback causes. The original grow geometry and spring tuning are unchanged.

V9.3: a single panel canvas renders the entire native grow shape, removing the rectangular split-canvas seam on the permanent dock. Ordinary opens/closes keep the original quick tempo; tool-to-tool switching uses the same spring with 72% of the opening period and 58% of the closing period. Serial completion and reduced-motion fallback remain intact.

V9.4 mobile: center the left dock, omit the external automatic update banner and scale, retain attribution with transparent background, compact drawing settings in ink mode, preserve action buttons, and reserve touch gestures on segmented controls. Mobile native grow keeps the upstream geometry at 1x canvas resolution, with reduced blur and no extra rim snapshot; stationary mobile chrome uses CSS glass. Map taps dismiss non-editing panels on all devices.

Mobile keyboard focus mode animates the live coordinate panel's position and width in both directions, with independent fade/slide transitions for the rail, logo and date navigation. The settled mobile coordinate panel uses CSS glass for responsive layout during visualViewport changes; native grow remains responsible for opening and closing. Browser tests simulate keyboard occlusion; real OS keyboards require physical-device validation.

## SBS public report archive (V9.5)
The statistics panel adds a Chinese SBS archive with a source-labelled historical snapshot, an explicit unknown official update time, and a unit directory using 12 thumbnails derived from the supplied SVGs. The date shown is the source page's displayed date, not the map date. The public page's real-time API, reuse terms and CORS have not been verified. No automatic collection or live unit-level combat reporting is enabled. Individual unit tabs link to verified public report pages (the 1st center uses the official directory pending a verified URL). The source link is informational. Existing maps and territory statistics are unchanged.

### SBS archive range and export
The date selector supports latest archived report, today, yesterday, trailing 30 days (inclusive), and custom inclusive dates in Europe/Kyiv. Revisions are deduplicated by scope and date; final records take precedence over snapshots. Missing days are indicated as incomplete coverage, and null values are never treated as zero. CSV is UTF-8 BOM and contains dated rows; JSON exports the selected original records and coverage. No hourly fetch is enabled yet: the inspected public report responses display inconsistent old dates and a stable authorized source has not been verified.

### Public aggregate synchronization candidate
Official responses establish UTC day bounds. The workflow dry-runs on the development branch and schedules once per hour on main after release. It validates report dates, source timestamps, category totals, and merges same-day revisions into one record. A separate sbs-cache branch is read from GitHub's raw file service with local fallback; this avoids token commits needing a Pages rebuild. No individual unit API is configured. Existing unit links remain. Actual runner access and raw-cache reachability require testing.

### Deployment
The cache branch is initialized separately. The default-branch workflow also runs on release pushes that change its configuration or sync script, and thereafter at minute 17 of each hour. The open SBS panel checks the cached JSON once a minute while visible, avoiding unnecessary DOM replacement when unchanged. Public raw-file availability is subject to CDN cache latency; local fallback preserves the last successfully loaded archive.
