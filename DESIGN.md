# Dashboard design-language mapping

The canonical specification and tokens live in [sleep2agi/anet-design](https://github.com/sleep2agi/anet-design), with the [client implementation](https://github.com/sleep2agi/agent-network-app/blob/main/src/theme.ts) as the original source. This file records Dashboard adoption, not a second design system.

## Workspace appearance

The Dashboard follows the [client style definitions](https://github.com/sleep2agi/agent-network-app/blob/main/src/theme-styles.ts). The login page, navigation, overview, conversations and task summary use the same semantic variables. The existing Legion 3D color preference remains independent.

| Style | Light background | Light accent | Dark background | Dark accent |
| --- | --- | --- | --- | --- |
| Warm Glow · 暖光氛围 | `#faf6f0` | `#9a5510` | `#141210` | `#f0b36a` |
| Neutral · 极简中性 | `#f6f7f9` | `#375ada` | `#111113` | `#7c93ff` |
| Mist · 冷雾蓝 | `#f3f6fa` | `#23599c` | `#0f1318` | `#76b1f8` |
| Sage · 松烟绿 | `#f4f7f5` | `#236b52` | `#101412` | `#6dc9a6` |
| Dusk · 石墨紫 | `#f6f5f9` | `#5b46b5` | `#121116` | `#a995ff` |

- `app/lib/theme-model.ts` defines supported choices. `anet-theme` stores the mode. `anet-theme-style` stores the palette family. With no saved choice the browser follows the OS using Warm Glow. The legacy Slack mode keeps its own light palette and restores the selected family on exit.
- `app/layout.tsx` resolves both values before the first paint. `ThemeSwitcher` updates the same root attributes when the OS, a control or another tab changes a preference. Swatches share the live declarations in `app/themes.css`.
- Use `--col-nav`, `--col-list` and `--col-chat` for the three panes. The conversation uses `--bubble-in` and `--bubble-out`. Use `--accent-fg` on solid `--accent` buttons and `--accent-text` on selected or tinted surfaces. Small text colors have been adjusted for contrast against the actual Dashboard surfaces.
- The overview collapses to a member list below 1024 CSS pixels. The conversation composer adapts to its available width even when an adjacent panel is open. Mobile navigation reserves space at both safe-area edges.

## Changes and verification

New canonical values require review in anet-design first. Dashboard adoption changes update README, this mapping and CHANGELOG together. Run `npm run gates`, inspect computed styles in the browser, and review dark/light screenshots and solid-button foreground contrast before integration. Public release still requires the repository's release checks and human confirmation.

`tests/appearance.test.mts` checks ten palette variants at a 4.5∶1 minimum for the foreground and surface combinations it covers. With a local Dashboard running, set `TEST_URL` to its origin and run `npx playwright test tests/e2e-workspace-appearance.spec.ts` to check the main responsive flows with synthetic data.
