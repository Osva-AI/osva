# Provider logo assets (Models module)

SVG path data for OpenAI, Anthropic (Claude), and Google Gemini marks are derived from
[Lobe Icons](https://github.com/lobehub/lobe-icons) (`packages/static-svg/icons/`), used under the
[MIT License](https://github.com/lobehub/lobe-icons/blob/master/LICENSE) (Copyright (c) 2023 LobeHub).

These files are vendored as minimal inline SVG React components only; the full `@lobehub/icons`
package is not installed as a dependency.

## Trademark notice

OpenAI, Anthropic, Claude, Google, and Gemini are trademarks of their respective owners. OSVA uses
these marks solely to identify compatible AI providers in the Console Models experience. This use is
not sponsorship or endorsement by those companies. If redistribution of a specific mark is not
permitted for your deployment, replace that mark with the neutral fallback in `ProviderLogo`.

## Files

| Provider enum   | Source in Lobe Icons      | Variant                          |
| --------------- | ------------------------- | -------------------------------- |
| `OPENAI`        | `icons/openai.svg`          | Monochrome (`currentColor`)      |
| `ANTHROPIC`     | `icons/claude-color.svg`    | Brand color `#D97757`            |
| `GOOGLE_GEMINI` | `icons/gemini-color.svg`    | Official multi-stop gradients    |