# pdf-fake-redaction-audit-cli

Check a PDF or image for privacy risks before sharing it. For a reporter reviewing a source document, a lawyer sending a brief or a finance team releasing an invoice, the first question is practical. Did the edit actually remove the information?

This local Node.js CLI flags five kinds of document structure. It reports locations and suggested next steps without printing the underlying text or metadata values. **Keep the original. Inspect and review a separate export.** A pass covers a narrow set of checks and cannot certify that a file is safe to disclose.

![Offline dashboard with detection results and a file inspector](evidence/1440x900-overview.png)

## Run from source

Use Node.js 22.2 or later with the built-in `node:zlib` CRC implementation. No package installation, account or network access is required. Local checks used Node.js 26.0.0 on macOS arm64. Other runtimes and platforms are unverified. This is a source snapshot with no published binaries or hosted service.

```sh
node bin/redaction-audit.mjs --help
node bin/redaction-audit.mjs scan corpus/overlay/brief.pdf
node bin/redaction-audit.mjs scan corpus --json
node bin/redaction-audit.mjs verify corpus/clean/divider.pdf
node bin/redaction-audit.mjs bench
node --test tests/*.test.mjs
```

Example from the [recorded scan](evidence/scan.txt)

```text
"corpus/overlay/brief.pdf"  PDF  HIGH  complete
  overlay • byte 608 • object 4 • Dark rectangle filled after overlapping text
  Apply true redactions that remove text. Export a new copy and check text selection and rendering.
```

`scan` accepts a single file or walks a directory recursively. Directory scans consider non-hidden names ending in .pdf, .png, .jpg or .jpeg, case-insensitively. A direct file is checked by signature. Use a stable folder you control. Symbolic links are not followed during traversal. Empty selections, inaccessible files and unsupported inputs fail inspection. `verify` accepts **one file**. All three commands accept `--json`. Scans and verification return an array of per-file records in JSON mode.

| Command | Exit 0 | Exit 1 | Exit 2 |
| --- | --- | --- | --- |
| scan | Inspection complete, even with risks | — | Incomplete or invalid input |
| verify | No targeted risk found | High risk found | Incomplete or invalid input |
| bench | All fixture expectations met | Results differ from expectations | Invalid corpus or operation failed |

Hold the export on **any nonzero verify exit**. Incomplete inspection takes precedence even when a finding was recorded. For a successful scan, read the findings before deciding what to release.

## What triggers review

| Risk | Evidence, using zero-based byte offsets | What to review |
| --- | --- | --- |
| Text overlays | A dark rectangle filled after overlapping text. The `re` operator and text-show operator are located separately. | Remove the underlying content with a true redaction tool. Recheck selection, text extraction and appearance. |
| Annotations | Content key or popup subtype on an annotation, including hidden notes | Review comment threads and remove linked popups. |
| Old revisions | Superseded object header, or the `/Prev` key for a linked earlier revision | Export a fresh copy without retained history. Preserve any signed original. |
| Form values | Field `/V` or `/DV` key, including values behind hidden widgets | Clear defaults and current values before flattening a copy. |
| Image metadata | PNG chunk type or JPEG marker, including text, EXIF GPS directory pointers, software tags and XMP | Strip ancillary metadata on export and review color and orientation. |

In Flate-compressed streams the physical offset identifies the `stream` keyword. `decodedOffset` locates the operator in the decompressed bytes. An image has no PDF object number. Risk levels reflect a conservative **review policy**. For instance, an old revision, a field or a metadata block can be intentional.

### Limits

- PDF checks support classic cross-reference tables and simple page streams. Plain and Flate streams, ordinary horizontal text, axis-aligned transforms and filled rectangles are the main target. Bounds use approximate glyph widths. Fonts, kerning, clipping, transparency and irregular shapes can produce misses or false alarms.
- Encrypted PDFs, cross-reference streams, object streams, XFA, unsupported operators such as XObject invocation, and unsupported filters can return incomplete. There is no OCR, full rendering, signature validation, embedded-file inspection, or general PDF metadata audit.
- PNG checks target 8-bit non-interlaced images and verify chunk CRCs and inflated row sizes. JPEG checks read marker structure and selected APP segments without decoding the pixel stream. No detection of information concealed in pixels, arbitrary steganography, all vendor tags or nested assets.
- Files are limited to 16 MiB. Additional parser budgets limit nesting, decompression, comparisons and findings. Structural checks do not validate every byte of a document. Work in isolation with untrusted inputs.

## Reproduce the benchmark

Open [dist/dashboard.html](dist/dashboard.html) from disk after downloading the source. The single file includes its data, styles, interactive SVG summary and controls. Filter by category, sort by file, size or offset and select a row for evidence. The dashboard displays **synthetic fixtures only**. No personal scans are added.

The [fixture writer](scripts/generate.mjs) records locations independently of the scanner. The [truth table](corpus/truth.json) binds each file to a SHA-256 digest and expected result. The [recorded run](dist/benchmark.json) located the expected risk type, PDF object where applicable and byte position in **25 of 25** positives, with **0 flags on 5** controls. These results describe the included examples only. See the [fixture notes](corpus/README.md), [independent checks](evidence/crosscheck.json) and [browser checks](evidence/browser.json).

## After a finding

For local document and image cleanup, [Picily](https://picily.com/) is an optional tool to consider. Check the selected workflow's offline and no-upload behavior before using sensitive files. This CLI has no integration with Picily. Recheck the exported file independently.

## Privacy and maintenance

Scans read inputs and write to standard output. Output includes paths and structure details, which can themselves be sensitive. Protect redirected logs. No telemetry or update checks run. Only `bench` writes reports under `dist/`. To remove the tool, delete your checkout and any logs you saved. See [security and privacy](SECURITY.md), [contributing and verification](CONTRIBUTING.md), [checksums](SHA256SUMS) and the [MIT license](LICENSE).
