# suya172.dev

[日本語版 (README-ja.md)](README-ja.md)

Source code for the personal profile and portfolio site `suya172.dev`.  
Combines a WebGL2 (GLSL ES 3.00) cel-shaded interactive hero with a scoped Tailwind CSS + DaisyUI portfolio section, built with Vite and TypeScript.

---

## Features

### Hero Stage (WebGL2 & TypeScript)
* **Cosmic Noise Background & Observation-Window Glass Shader** (`shaders/eye.frag`): Quantized fBm nebulae, parallax starfields, subtle glass refraction, pseudo chromatic dispersion along the eye rim, specular diagonal gloss reflections, and beveled soda-lime glass edges.
* **Interactive Cel-Shaded Giant Cyclops Eye** (`shaders/eye.frag`, `src/state.ts`): Rendered via analytical ray-sphere intersection and spherical SDFs. Supports smooth cursor gaze tracking, automatic blinking, idle drowsy nodding (`8s`) transitioning into deep sleep, drag/swipe petting ("happy" state), tap & device shake reactions (`DeviceMotionEvent`), and 15fps stepped expressions with matching particles across 7 hover reactions (`sparkle`, `lockon`, `star`, `heart`, `spiral`, `music`, `question`).
* **`@suya172` Title Shader** (`shaders/title.frag`): Renders a self-hosted `JetBrainsMono Nerd Font (Bold)` offscreen texture with crisp outlines, 2-layer extruded shadows, cursor-reactive aurora shimmer, and micro-glitch effects.
* **Clear-Glass Custom Cursor & Trail Particles** (`src/main.ts`): Displays a custom SVG pointer and 2D canvas particle trails reacting to movement, clicks, and link hovers on fine-pointer desktop environments.
* **Automatic Viewport Pausing & Accessibility**: Uses `IntersectionObserver` to pause WebGL2 rendering when `#hero-frame` is scrolled out of view, falls back cleanly to `public/assets/eye-fallback.svg` when WebGL2 is unavailable or context is lost, and respects `prefers-reduced-motion: reduce`.

### Portfolio Section (`#portfolio`)
* **Scoped Light Theme (`wakaba`)** (`portfolio/section.html`, `portfolio/styles/input.css`): Injected into `index.html` by a custom Vite plugin (`suya172-portfolio-section`) using Tailwind CSS v4 and DaisyUI v5 scoped strictly to `#portfolio`.
* **Interactive Color Palette Swatches** (`src/palette.ts`): Click-to-copy color swatches with `aria-live` status updates and strict CSP compliance (no inline styles).
* **Automated Asset Optimization & Verification** (`scripts/build_portfolio.py`, `scripts/verify_dist.py`): Auto-orients and strips EXIF metadata from raster images, subsets self-hosted `IBM Plex Sans JP` and `IBM Plex Mono` WOFF2 fonts to only used glyphs, and verifies zero local-path leaks, zero external CDN references, and valid CSP headers in `dist/`.

### Externalized Configuration
* **Dynamic SNS Links & Density Layout** (`config/links.json`, `src/links.ts`): Validates `https://` URLs and local icon paths, dynamically generates links, and adjusts pill dimensions via `data-link-density` (`normal` / `medium` / `compact` / `dense`) based on link count.

---

## Tech Stack
* **Build & Frontend**: Vite (`8.x`), TypeScript (`strict`), Tailwind CSS v4 (`@tailwindcss/vite`), DaisyUI v5
* **Graphics & Shaders**: WebGL2 API + GLSL ES 3.00
* **Asset Processing & Verification**: Python 3.12 (`Pillow`, `fontTools`, `Brotli`)
* **Quality & Testing**: Biome (lint & format), Vitest (unit tests), Playwright (E2E, headless WebGL2, fallback & CSP checks)
* **Hosting & Security**: Cloudflare Pages + `public/_headers` (strict `script-src 'self'` CSP, `nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`)

---

## Directory Structure

```text
.
├── .github/workflows/
│   └── deploy.yml              # CI checks and Cloudflare Pages deployment
├── Makefile                    # Shorthand targets (build, check, test, serve, dev, preview-portfolio, clean)
├── biome.json                  # Biome formatter & linter configuration
├── index.html                  # Root HTML entry (contains <!-- PORTFOLIO_SECTION -->)
├── package.json                # Node dependencies & npm scripts
├── requirements.txt            # Python dependencies (Pillow, fontTools, Brotli)
├── tsconfig.json               # TypeScript compiler configuration
├── vite.config.ts              # Vite config + portfolio section & dev asset plugin
├── vitest.config.ts            # Vitest unit test configuration
├── config/
│   └── links.json              # Username, SNS links, icon paths, and reaction definitions
├── portfolio/
│   ├── section.html            # Portfolio markup (#portfolio)
│   ├── styles/input.css        # Tailwind CSS v4 + DaisyUI wakaba theme & fonts
│   └── assets/                 # Portfolio images (e.g., avatar.jpg)
├── public/
│   ├── _headers                # Security headers for Cloudflare Pages
│   └── assets/
│       ├── eye-fallback.svg    # Static SVG fallback when WebGL2 is unavailable
│       ├── favicon/            # Favicon
│       ├── fonts/              # Self-hosted JetBrainsMono Nerd Font (WOFF2)
│       └── icons/              # SVG icons for SNS links
├── scripts/
│   ├── build_portfolio.py      # EXIF stripping & IBM Plex WOFF2 subsetting for dist/
│   ├── verify_dist.py          # Security, CSP, EXIF, and artifact checks for dist/ & src/
│   └── prepare_assets.py       # Nerd Font WOFF2 subsetting helper script
├── shaders/
│   ├── eye.vert                # Vertex shader for cosmic background & cyclops eye
│   ├── eye.frag                # Cosmic noise, cyclops eye, particles, and glass shader
│   ├── title.vert              # Vertex shader for the @suya172 title
│   └── title.frag              # Fragment shader for the @suya172 title
├── src/
│   ├── main.ts                 # App bootstrap, WebGL2 loop, pointer/pet/shake & custom cursor
│   ├── renderer.ts             # WebGL2 shader compilation, uniform updates, and rendering
│   ├── state.ts                # State machine (entry, gaze, drowsy/sleep, happy, shake, 15fps timer)
│   ├── links.ts                # Safe config parser & URL/icon validator
│   ├── palette.ts              # Click-to-copy palette swatch controller
│   ├── palette-preview.ts      # Entry point for standalone portfolio preview
│   ├── *.test.ts               # Vitest unit tests
│   └── styles/hero.css         # Hero layout, SNS pills, and custom cursor styles
└── tests/
    └── e2e.mjs                 # Playwright E2E verification script
```

---

## Customization

### Editing SNS Links & Icons
Edit `links` in [config/links.json](config/links.json) and place the corresponding SVG files under `public/assets/icons/`.

```json
{
  "username": "@suya172",
  "links": [
    {
      "id": "github",
      "label": "GitHub",
      "url": "https://github.com/suya172",
      "icon": "./assets/icons/github.svg",
      "reaction": "sparkle"
    }
  ]
}
```
* `url`: Must use `https://`.
* `icon`: Must reference a local path under `./assets/` or `/assets/`.
* `reaction`: Choose from `"sparkle"`, `"lockon"`, `"star"`, `"heart"`, `"spiral"`, `"music"`, or `"question"` (cycles automatically by index if omitted).

### Editing the Portfolio Section
Update [portfolio/section.html](portfolio/section.html), [portfolio/styles/input.css](portfolio/styles/input.css), and files in `portfolio/assets/`.  
To preview only the portfolio section with live reload (without the WebGL2 hero), run `npm run preview:portfolio` (or `make preview-portfolio`) and open `http://localhost:4174/`, or visit `/portfolio-preview` while running `npm run dev`.  
Because `public/_headers` enforces a strict CSP (`script-src 'self'`, `style-src 'self'`), do not add inline `<script>`, `<style>`, or `style="..."` attributes to HTML files (`npm run verify:dist` rejects them).

---

## Build & Local Development

### Prerequisites
* **Node.js** (24 recommended, matching CI) & **npm**
* **Python 3.12** (`Pillow`, `fontTools`, `Brotli`)
* **Playwright Chromium** (required only for `npm run test:e2e`)

```bash
# Install Node.js and Python dependencies
npm ci
pip install -r requirements.txt

# Install Chromium for Playwright E2E tests (if needed)
npx playwright install chromium
```

### Commands

```bash
# Start Vite development server
npm run dev          # or: make dev

# Start standalone preview for portfolio/section.html (http://localhost:4174, live reload)
npm run preview:portfolio  # or: make preview-portfolio

# Run typecheck, Biome lint/format check, and Vitest unit tests
npm run typecheck
npm run lint
npm run test:unit
make test            # runs typecheck + lint + test:unit

# Build production bundle to dist/ (Vite build + EXIF strip + font subsetting)
npm run build        # or: make build

# Verify dist/ security, CSP headers, EXIF removal, and hashed assets
npm run verify:dist

# Run Playwright E2E tests against dist/ (headless WebGL2 + mobile + fallback)
npm run test:e2e

# Run full verification suite (typecheck, lint, test:unit, build, verify:dist, test:e2e)
npm run check        # or: make check

# Preview built dist/ locally (http://127.0.0.1:8080 with make serve)
make serve           # or: npm run preview
```

---

## Cloudflare Pages Deployment
* **Automated Deployment (GitHub Actions)**: [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)
  * Triggered on `push` to `main` or via `workflow_dispatch`.
  * Runs `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run build`, and `npm run verify:dist` before deploying `dist/` via `cloudflare/wrangler-action`.
  * Requires `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_PAGES_PROJECT` configured in GitHub Secrets.
* **Cloudflare Pages Git Integration**:
  * **Build command**: `npm run build`
  * **Build output directory**: `dist`

---

## Credits
* **Original Cyclops Icon Design**: `@bbb8627` ([Picrew: 48225](https://picrew.me/ja/image_maker/48225/))
* See [CREDITS.md](CREDITS.md) for font and SNS icon license details.
