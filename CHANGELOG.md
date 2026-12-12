# Changelog

## 0.5.0 (2026-12-12)
- New: **Copy as Markdown** panel on your Mobalytics PoE2 character page (`mobalytics.gg/poe-2/profile/<account>/characters/<name>`). Same Markdown format as the poe.ninja export, so the builder's character import reads it. Click-only and local: reads the open page (embedded character data and item tooltips) when you click, sends nothing. Temporary until GGG OAuth import works; manual personal use only (Mobalytics' terms forbid automated extraction).
- New host access: `https://mobalytics.gg/poe-2/profile/*` (content script only).
- Markdown: gem levels are left out when the source does not give them; the header says which site the data came from ("Mobalytics data: ...").

## 0.4.3
- Version bump for the listed AMO submission.

## 0.4.2
- Original extension icon and logo.

## 0.4.1
- MIT license, AMO lint fixes (no innerHTML), Firefox 140+ minimum for data collection permissions.

## 0.4.0
- Compare two poe.ninja characters, passive tree overlay, Copy as Markdown, Download .md.
