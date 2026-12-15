# Report assets

- `Onest.ttf`: Onest variable font (weights 100–900), bundled for offline Cyrillic and Uzbek/Latin rendering. Source: https://github.com/google/fonts/tree/main/ofl/onest. SIL Open Font License in `OFL.txt`.
- `birla.png`: transparent raster of `frontend/public/brand/birla-black.svg`, generated with resvg-py at 365 px. Regenerate if the shared brand mark changes. resvg-py is build tooling only, not a runtime requirement.

Report colors are read directly from the light `:root` tokens in `frontend/src/finance/ui/tokens.css`. Pillow is the only added runtime dependency. No external renderer receives sales data.
