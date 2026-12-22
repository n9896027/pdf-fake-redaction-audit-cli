# Synthetic fixture ledger

All content is invented. Names refer to document roles. No client, account, actual address or identifying record was used. The GPS sample contains zero latitude and longitude.

| Folder | Cases | Design |
| --- | ---: | --- |
| overlay | 5 | Literal, array and hex text, split streams, Flate stream. Black fills use grayscale, RGB or CMYK. |
| annotation | 5 | Hidden or non-viewing notes, free text and linked popups. Each linked pair counts as one retained comment. |
| revision | 5 | A prior page stream remains in a classic incremental revision, followed by an updated page. |
| form | 5 | A hidden widget carries a current value, default, blank current value with default, parent hex value or parent default. |
| metadata | 5 | PNG author, software, international XMP, JPEG GPS and JPEG XMP. |
| clean | 5 | A standalone bar, divider, printed PDF keywords, PNG pixels and a grayscale JFIF image. |

The writer creates real page trees, xref offsets, image chunks and JPEG tables. It captures byte anchors at serialization and never calls the detector. For each file, [truth.json](truth.json) gives its relative path, note, digest and expected location. A null expectation denotes a negative control. Offsets start at zero. A compressed fixture has a physical stream anchor plus a separate decoded position. Rebuild using `node scripts/generate.mjs` from the repository root.
