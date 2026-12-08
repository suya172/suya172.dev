# suya172.dev

Source code for the personal profile site `suya172.dev`.  
Built with framework-free static HTML/CSS and anime-style cel-shaded shaders powered by Rust (WebAssembly) + WebGL2 (GLSL ES 3.00).

## Features
* **Cosmic Noise Background & Observation-Window Glass Shader**: Quantized fBm nebulae, parallax starfields, soft optical diffusion, subtle chromatic dispersion, fixed low-glare reflections, and beveled soda-lime glass edges create clear depth separation between the foreground UI and the cyclops eye behind the glass.
* **Cel-Shaded Giant Cyclops Eye**: Rendered via analytical ray-sphere intersection and spherical SDFs, featuring cursor tracking, automatic blinking, an idle drowsy nodding animation, and 15fps stepped expressions with matching particles on SNS link hover.
* **`@suya172` Title Shader**: Renders a self-hosted Nerd Font texture with a crisp outline, 2-layer extruded shadow, cursor-reactive aurora shimmer, and micro-glitch effects.
* **Externalized Config & Auto Layout**: Automatically adjusts card sizes, spacing, and margins based on the number of entries in `config/links.json`.
* **Pop Custom Cursor**: Displays a two-tone cel-shaded arrow cursor with cel-style trail particles reacting to pointer movement and clicks.
* **Fallback & Accessibility**: Gracefully falls back to a static SVG when WebGL2 is unavailable and suppresses motion under `prefers-reduced-motion: reduce`.

---

## Tech Stack
* **Frontend**: Semantic HTML5 / Vanilla CSS3 / ES Modules (zero JavaScript frameworks)
* **Graphics & State**: Rust (`1.99.0`, pinned via `rust-toolchain.toml`) + WebAssembly (`wasm-bindgen`, `web-sys`, `glow`) + WebGL2 / GLSL ES 3.00
* **Build & Optimization**: `wasm-pack` + `wasm-opt -Oz`
* **Hosting & Security**: Cloudflare Pages + `public/_headers` (strict CSP / `nosniff` / `DENY`)

---

## Directory Structure

```text
.
├── Cargo.toml                  # Rust dependencies and Release/wasm-opt profile
├── Makefile                    # check / test / build / serve / clean
├── rust-toolchain.toml         # Pinned Rust toolchain and target
├── config/
│   └── links.json              # Username, SNS links, and icon configuration
├── public/
│   └── _headers                # Security headers for Cloudflare Pages
├── scripts/
│   ├── build.sh                # WASM build and dist/ packaging script
│   └── prepare_assets.py       # Nerd Font WOFF2 subsetting script
├── shaders/
│   ├── eye.vert                # Vertex shader for the eye and cosmic background
│   ├── eye.frag                # Cosmic noise, cyclops eye, particles, and glass shader
│   ├── title.vert              # Vertex shader for the title
│   └── title.frag              # Shader for the @suya172 title
├── src/
│   ├── lib.rs                  # WASM entry point, DOM events, and rAF loop
│   ├── renderer.rs             # WebGL2 initialization and shader rendering
│   └── state.rs                # State machine, gaze tracking, drowsy mode, stepped timer
└── web/
    ├── index.html
    ├── style.css
    ├── main.js                 # Loads links.json, builds DOM, custom cursor, boots WASM
    └── assets/
        ├── eye-fallback.svg    # Static SVG fallback when WebGL2 is unavailable
        ├── fonts/              # Self-hosted Nerd Font (WOFF2)
        └── icons/              # SVG icons for SNS links
```

---

## Editing Links & Icons
Edit the `links` array in [config/links.json](config/links.json) and place the corresponding SVG files under `web/assets/icons/`. The layout automatically adapts to the number of links.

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
* `reaction`: Choose from `"sparkle"`, `"lockon"`, or `"star"` (assigned automatically in sequence if omitted).

---

## Build & Local Development

### Prerequisites
* Rust toolchain (`rustup` automatically installs `1.99.0` and the `wasm32-unknown-unknown` target per `rust-toolchain.toml`)
* `wasm-pack`

```bash
# Example setup if not already installed
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
```

### Commands

```bash
# Check formatting and Clippy lints (zero warnings)
make check

# Run Rust unit tests
make test

# Build production bundle (outputs to dist/)
make build

# Serve locally for verification (http://localhost:8080)
make serve
```

### Cloudflare Pages Deployment
* **Automated Deployment (GitHub Actions)**: [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)
  * Triggered on `push` to `main`. Runs `cargo fmt`, `clippy`, `test`, `bash scripts/build.sh`, and a local-path leak check on `dist/` before deploying to Cloudflare Pages.
  * Uses `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` configured in GitHub Secrets/Variables (if your project name differs from `suya172-dev`, set `CLOUDFLARE_PAGES_PROJECT` in Repository Variables or update `--project-name` in the workflow).
* **Using Cloudflare Pages Git Integration**:
  * **Build command**: `bash scripts/build.sh`
  * **Build output directory**: `dist`

---

## Credits
* **Original Cyclops Icon Design**: `@bbb8627` ([Picrew: 48225](https://picrew.me/ja/image_maker/48225/))
* See [CREDITS.md](CREDITS.md) for font and SNS icon license details.
