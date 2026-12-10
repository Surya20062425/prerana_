# Leandro Puca — reconstructed static site

This folder is a local reconstruction of the **published client-side site** at
https://www.leandropuca.it , captured on 10 December 2026.

## Important: what this is not

This is **not** the original source repository, build environment, or private
source code. The live site is a static site; this package contains only the
files served to the browser (HTML, CSS, JavaScript, fonts, images, video, and
the downloadable resume). No server-side code, build configuration, or original
repository history is included.

The original repository is not public: the GitHub account `leandropuca` has zero
public repositories, and public code searches did not find the site. The code may
be private or local to its owner. Treat this folder as an offline copy of the
deployed front end, not as official source.

## Contents

- `index.html` — the one-page portfolio
- `project-*.html` — 10 case-study pages
- `assets/` — images, video, the RELUMA/three.js scene modules, and the resume PDF
- `fonts/` — self-hosted Big Shoulders Display and Familjen Grotesk
- `js/` — GSAP, ScrollTrigger, Lenis, and the custom RELUMA script
- `MANIFEST.sha256` — SHA-256 checksums for every file

## Run locally

Modules require an HTTP server, so do not open the HTML with `file://`:

```bash
cd leandropuca-source
python3 -m http.server 8000
```

Then open http://localhost:8000/

The main page uses WebGL and a scroll-driven 3D scene. It includes
`prefers-reduced-motion` and no-WebGL fallbacks. The quote carousel and brand
strip have pause controls.

One font, IBM Plex Mono, is still loaded from Google Fonts; everything else is
local. Offline, that label font falls back to the system monospace stack.

## Notes and limits

- Relative paths are unchanged, so the site works when the folder is served
  from its root.
- All 11 HTML pages and every referenced local asset are present. The only
  unresolved string is a JavaScript template literal
  (`project-${SL[p[0]]}.html`) that generates a URL at runtime, not a static
  file. A local server test loaded the homepage and PRKD case study with zero
  failed network requests; the homepage's RELUMA canvas initialised and all six
  PRKD images decoded.
- Site content, images, video, and the resume remain the copyright of their
  respective owners. Fonts are open-source (OFL); three.js is MIT. This copy is
  provided for personal/offline inspection and reconstruction only; do not
  redistribute the copyrighted assets.
- No analytics, cookies, or contact form are present in the static files.
# prerana
