# WebIntentOS Interface Direction

## Product and audience

WebIntentOS is an operational console for reviewers and finance/operations teams. Its interface should make state, permissions, workflow progress, and recovery easy to scan; it is not a marketing landing page.

## Direction

Use a precise, restrained control-room aesthetic: dark slate canvas by default, quiet neutral surfaces, and a single blue-indigo action accent. Use glass for the command surface, shell chrome, metric cards, and transient overlays; keep tables and logs opaque for legibility. The glass treatment uses a soft layered background, 16–22px blur, a crisp hairline edge, and restrained shadow rather than a glow. The Resolve-AI reference contributes its clear left-aligned hierarchy, compact navigation, and neutral blue enterprise chrome without copying its page-specific branding.

## Tokens

| Token | Value |
|---|---|
| Canvas | `oklch(0.16 0.018 255)` |
| Surface | `oklch(0.205 0.02 255)` |
| Raised surface | `oklch(0.235 0.022 255)` |
| Primary text | `oklch(0.94 0.012 255)` |
| Secondary text | `oklch(0.74 0.018 255)` |
| Border | `oklch(0.34 0.02 255)` |
| Accent | `oklch(0.62 0.14 255)` |
| Success / warning / danger | Semantic green / amber / red |
| Radius | 8px controls, 12px panels, 16px login surface |
| Shadow | One restrained layered shadow for elevated surfaces |

Light mode uses the same roles with paper-white canvas and dark slate text. Colors are implemented as CSS custom properties and Tailwind v4 theme values.

## Type and spacing

- Inter is the interface and heading family; IBM Plex Mono is reserved for IDs, hashes, timestamps, and monetary values.
- Type scale: 12px metadata, 14px controls and dense data, 16px body, 20px section heading, 28px page heading.
- Use an 8px spacing rhythm, with 16px control padding, 24px section gaps, and 32px page gutters on wide screens.
- Keep operational copy short and sentence-case. Use tabular numerals for money and counts.

## Layout and motion

- Desktop: 224px navigation rail, sticky top control bar, flexible work area, and the existing workflow rail when a plan is open.
- Mobile: compact bottom navigation, horizontally scrollable scenario shortcuts, a two-action command row, and two-column metric cards; no fixed-width tables or horizontal page overflow.
- The signed-out view is a dedicated login screen. A failed session check shows a server-unavailable state; a valid unauthenticated session shows login. Neither is described as the other.
- Use 150-200ms transitions only for interaction feedback and workflow state changes. Respect reduced motion and show visible keyboard focus.
- Glass uses 16px blur, a subtle border, and a solid fallback. Dense data surfaces remain opaque.

## Deliberately excluded

- No neon, rainbow gradients, glowing CTAs, decorative emoji, or "AI sparkle" motifs.
- No glass treatment on dense tables or audit content.
- No new chart, animation, or component-library dependency.
- No changes to API contracts, authorization rules, workflow execution, or intent compilation.

## Design references

- [Vyre design system](https://github.com/gapra/vyre): `packages/skill/SKILL.md`, `references/styles/glassmorphism.md`, and `references/styles/mobile-first.md`. Applied its guidance to keep glass surfaces selective, keep dense data opaque, use blur and crisp borders, and preserve thumb-friendly mobile targets.
- [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill): supplementary UI pattern reference.
