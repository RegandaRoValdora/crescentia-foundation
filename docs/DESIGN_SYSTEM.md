# Design System — Botanical Precision & Glassmorphism

Synthesized visual system for **Crescentia Foundation** (`crescentiafoundation.me`), fusing four curated references with Brand Guidelines v1.0.

## Aesthetic Pillars

1. **Organic × Geometric:** Real blush-rose botanical macro photography paired with the crisp white geometric Crescentia rose line-mark.
2. **Dark Botanical Precision:** Deep obsidian-navy feature bands (`#0D121B`) with fine `1px` hairline framing boxes, tiny square corner anchor nodes (`□`), micro monospace annotations (`JetBrains Mono`), and high-contrast serif display type.
3. **Modern Editorial Clarity:** Light Warm Ivory canvas (`#F9F5F0`), rounded full-bleed showcase banners, clean arrow-pill CTAs (`Explore Ana` + `↗`), and generous breathing room.
4. **Spatial Glassmorphism & Bento:** Multi-layered frosted glass surfaces (`backdrop-filter: blur(18px) saturate(140%)`), luminous hairline inner borders, floating glass spatial pins anchored to imagery, asymmetric bento grids, and mixed upright + *italic* serif headlines.

## Color Tokens

| Token | Hex | Role |
| --- | --- | --- |
| `--warm-ivory` | `#F9F5F0` | Primary light canvas (~60%+) |
| `--surface-white` | `#FFFFFF` | Clean raised surfaces |
| `--obsidian-navy` | `#0D121B` | Dark botanical editorial band canvas |
| `--crescere-navy` | `#1C2331` | Primary ink, dark anchors, primary pills |
| `--rose-petal` | `#D89D9D` | Signature accent, geometric nodes, ambient orbs |
| `--rose-petal-soft` | `#F4E6E6` | Soft chip/pill fills and glass tint |
| `--rose-petal-deep` | `#9E5E5E` | High-contrast accessible rose text on light surfaces |
| `--blush-gold` | `#E2B6A6` | Warm secondary highlight and dark-surface eyebrow |
| `--charcoal` | `#242422` | Body copy |
| `--muted` | `#625E58` | Secondary metadata copy |

## Glassmorphism System

- **Light Glass Card (`.glass-light`):** `rgba(255, 255, 255, 0.56)` + `backdrop-filter: blur(18px) saturate(150%)`, `1px solid rgba(255, 255, 255, 0.78)` border, subtle inner top highlight, soft rose-navy diffused shadow.
- **Dark Glass Card (`.glass-dark`):** `rgba(20, 27, 40, 0.55)` + `backdrop-filter: blur(18px) saturate(140%)`, `1px solid rgba(249, 245, 240, 0.14)` border, crisp blush-rose hover border.
- **Floating Glass Pin (`.glass-pin`):** Compact translucent pill anchored to hero/showcase imagery with a tiny glowing dot indicator and delicate hairline connector line.
- **Ambient Backdrop Mesh:** Subtle radial Rose Petal (`#D89D9D`) and Blush Gold (`#E2B6A6`) atmospheric light fields drifting softly behind glass surfaces so translucency has real depth and color refraction.

## Typography Pairing

- **Display Serif:** `Cormorant Garamond` (weights 400–700, upright + *italic* contrast within headlines)
- **UI & Body Sans:** `Inter` (weights 400–600)
- **Micro Technical Mono:** `JetBrains Mono` (weights 400–500, `0.68–0.78rem`, tracked uppercase labels and step indices)

## Site Architecture (6 Pages + 404)

| Page | File | Purpose |
| --- | --- | --- |
| Home | `index.html` | Signature fusion landing page: glass hero w/ floating spatial pins, dark botanical Ana showcase, bento overview of 4-phase roadmap, latest dispatches, connect band |
| About | `about.html` | *Crescere* philosophy, rose + geometric emblem showcase, Vision & Mission, unified internal operating model |
| Ana | `ana.html` | Deep-dive on flagship **Ana — AI Data Infrastructure**: dark botanical hairline frame, 12/12 modalities grid, 64 live datasets snapshot, CLI/MCP access, Ed25519 attestation |
| Roadmap | `roadmap.html` | Detailed 4-phase / 15-step circular-economy timeline with interactive phase filter tabs and progress visualization |
| Updates | `updates.html` | Filterable dispatch archive (`All`, `Foundation`, `Ana`, `Social`) |
| Connect | `connect.html` | Official channels directory (X, GitHub, Ana, ProtonMail, Bluesky coming soon), one-click email copy, and channel verification notice |
| 404 | `404.html` | Brand-aligned glassmorphism fallback page |
