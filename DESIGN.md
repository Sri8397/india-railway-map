# RailScanner design

Flat, bold and Indian-railway flavoured. Tokens live at the top of `web/src/app.css`.

## Colour
| Token | Value | Use |
|---|---|---|
| `--board` | `#ffc813` | Station-board yellow: header, station boards, panel tops |
| `--ink` | `#141a46` | Text, main buttons, strong borders, selected states |
| `--blue` | `#2438c9` | The chosen route, links and focus rings only |
| `--signal` | `#c92a20` | Status only: live, warnings, `+1` day |
| `--paper` | `#faf9f6` | Page background and map land |
| `--soft` | `#f1efe9` | Quiet fills |
| `--line` / `--muted` | `#e4e2dc` / `#5b6078` | Borders / secondary text |

Yellow is the brand, navy does the work, everything else stays quiet. One coloured tag per card.

The map draws lines in one blue-grey family: darker and thicker means faster trains. The network fades to 25% behind a chosen route. "Colour every line type" in Layers brings back a colour per type. Line colours live in `web/src/lib/map/style.js`.

Night mode restates the same tokens under `[data-theme="dark"]` in `app.css`: black ground with neutral greys (no blue tint), soft white lettering, a dark header, and yellow for the main button, selected chips and station boards. The railway switch in the header sets it for the whole site, map included.

## Type
Anek Latin with Anek Devanagari (self-hosted). Headings are heavy and slightly condensed.

## Shapes
- The track-and-sleeper strip closes the header and opens the footer.
- 2px borders; the few things that matter most get a 3px ink border and a solid drop.
- Trains, stations and journeys are cards. Station codes sit in ink chips.
- One illustration, on the home page: pale navy tints, with colour only on the sun and the train. No gradients for decoration, no glass effects.

## Behaviour
- Travel date is optional. With no date, running days are not applied and the page says so.
- Every list has an empty state; every load has a waiting message.
- Motion stops under `prefers-reduced-motion`.
