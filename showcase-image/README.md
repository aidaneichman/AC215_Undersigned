# Showcase image

Sources for the 10 candidate images for the AC215 Project Showcase card. Each one is a plain HTML page (SVG or canvas, no build step) that renders to a 1600x900 `Undersigned.png`.

## Where it shows up

The showcase page shows each project as a card: the image at about 318x178, then the project name as the card title, then the description. So the name is already printed under the image. The image has to read at that small size.

## The 10

| # | Folder | Idea |
|---|---|---|
| 1 | `01-who-won-mosaic` | Speech bubble of exactly 2,720 tiles, one per ask, in the real verdict split |
| 2 | `02-magnifier` | 3,529 sheets (one per page of the LCRI response doc); the lens shows the answers inside |
| 3 | `03-comment-splits` | One comment splits into verdict ribbons; adopted reaches the rule, declined falls away |
| 4 | `04-277-one-answer` | Page 1,786 pulled from the stack, tied to the 277 people who asked the same thing |
| 5 | `05-pile-who-was-heard` | Stack of comments threads into a record, rows sized to the real split |
| 6 | `06-verdict-tabs` | Response document with a tab per verdict |
| 7 | `07-536-yellow` | 2,720 tiny speech bubbles, 536 filled (asks that changed the final rule) |
| 8 | `08-iris-sorts` | Iris sorts comments into four verdict bins |
| 9 | `09-moved-the-rule` | Each comment tied to the rule line it argues about |
| 10 | `10-277-numerals` | "277" built from 277 figures |

## Where the group is

- Poll after the final 10 PDF: 2 got the most votes, then 4 and 6.
- Aadil: 2 and 4 are equally good on visuals and memorability; the question is the text.
- Open questions:
  - Numbers in the image? They may be too niche, since only we know what they mean.
  - Text at all? Maybe just a slogan, or the name, since most other teams put their name in.
  - Will it be used as a small logo? If so, bare minimum text and no numbers.
- Aadil's idea, combining 2 and 4: keep the hexagonal cloud, replace each person icon with the green/yellow/red check marks, and replace the red lines with 3's Sankey-style flows.

## Editing and rendering

Open any `index.html` in Chrome to see it live. To write the PNG:

```bash
cd showcase-image
./render.sh 02-magnifier
```

This needs Google Chrome and `python3` with Pillow (`pip install pillow`). Headless Chrome screenshots a 1600x1200 window, so the script keeps the top 1600x900. Folders 04 and 10 load `fonts.css` (Inter, embedded) and `lib.js` from their own folder.

To check the card read, shrink the PNG to 318x178 and look at it next to other teams' cards.

## Rules we have been holding to

- Real numbers only, from `data/derived/outcomes/*/graph.json`: 2,720 asks across 3 rules; declined 1,299 (48%), no change 775 (28%), adopted 468 (17%), partly 178 (7%); 536 changed the final rule; 277 commenters got one declined answer on page 1,786 of 3,529.
- When colors mean verdicts, keep the real proportions. Green should never dominate, since most asks are declined.
- Flat and hand-made looking. No glow, gradients, bokeh, or anything that reads as AI art.
- No agency logos or seals, no readable invented rule text, no water imagery as the main idea (we want to grow past water rules).

Palette used across most of them: cream `#F3EEE3`, navy `#1F2A44`, green `#2E7D4F`, red `#C8452D`, ochre `#C9962B`, slate `#8C97B0`.
