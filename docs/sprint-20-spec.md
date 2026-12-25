# Sprint 20: the Apple look

Built Dec 21, 2026. The design phase, brought forward before the foundations (now Sprints 21–28). Same features and pages; a new look across every tab, in `src/app/design.css`, loaded after `globals.css` so the change is one file to review or roll back.

## Direction

Modelled on Apple's own apps (Fitness, Health, Settings) and iPadOS sidebars.

- **Type:** the system font, so SF Pro on Mac and iPhone (system UI fonts elsewhere). Large titles 34 px (30 on the phone), section titles 22, card titles 17. Big numbers in SF Pro Rounded, as in Fitness. The Bloomie wordmark keeps Archivo, in the accent colour.
- **Surfaces:** the grouped background (#f2f2f7; true black in dark mode), white rounded cards (16 px) with a soft shadow instead of borders, hairline separators.
- **Materials:** the sidebar, the phone's tab bar, the More sheet and chart tooltips are frosted glass (blur and saturation over a translucent fill).
- **Accent:** spruce green #1c6e55 in light mode (white text passes AA), mint #3ccf9a in dark mode. Chart and sport colours are unchanged: they were validated for colour-blind separation.
- **Controls:** filled accent buttons and grey-tinted quiet buttons (accent text), 10 px corners, a slight press-down; filled input fields with a soft focus ring; segmented controls for the Plan and Metrics sub-tabs; pills for filters, chips and ratings; disclosure chevrons on folding panels.
- **Lists and tables:** small uppercase column heads, hairline rows, a light hover, today highlighted in the accent tint.
- **Calendar:** each day a rounded card, workouts as soft rounded tiles keeping their sport edge; on the phone, each week one grouped card.
- **Motion:** pages fade up 6 px in 0.32 s; the More sheet slides up; buttons, tabs and cards ease their colour and shadow. All off with Reduce Motion.
- **Phone chrome:** browser and home-screen app colours follow light or dark mode; the offline cache is bumped (v3) so the phone app picks up the new look.

## Checked

Screens rendered with the new styles: Plan → Progress (tiles, checklist, insight card, form, table) on desktop light and dark and on a 390 px phone with the More sheet open, and the Calendar month view. Typecheck, 272 tests (269 pass, 3 replay skip) and build pass. Not yet seen with real data on your devices.

## Not changed

No page structure, data or behaviour. Print stays plain.
