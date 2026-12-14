# Magnifier, phrase variants

Same design as `02-magnifier`, with the phrase set from the URL so you can try wording without editing code.

Open `index.html?l1=...&l2=...` in Chrome:

- `l1`: muted first line. Use `|` for a line break, for example `l1=The government|wrote back.`
- `l2`: bright last line, `|` works here too
- `br`: height of the text block in grid rows (13 for one line, 22 for three lines)
- `mr`: right margin in px, so the text clears the lens (default 150)
- `notext=1`: no phrase

Example:

    index.html?br=22&l1=The%20government%7Cwrote%20back.&l2=Good%20luck%20finding%20it.

To render one to a PNG, use the same Chrome command as `../render.sh` with the query string on the file URL, then crop the top 1600x900.

`card-size.png` shows all seven at the real card size. In order: Thousands / Millions / law / rule / Good luck / Who got heard? / no text.
