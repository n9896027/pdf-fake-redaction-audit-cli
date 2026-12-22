# Contributing

Use fictional fixtures only. Never attach a real case, client document, raw metadata dump or private file path. Keep discussions professional and report reproducible behavior using the smallest synthetic example. For sensitive reports, follow [SECURITY.md](SECURITY.md).

## Review a change

1. Explain the target structure and the nearest legitimate look-alike.
2. Add a positive case and a control. Record a position from the writer or an independent parser. Do not import the scanner into the writer.
3. Keep runtime modules and unit tests on the Node standard library. Preserve the distinction between an observed risk and an incomplete inspection.
4. Run the following from the repository root. Keep generated files and the truth table in sync. Review every change in the generated diff, especially binary changes from different zlib versions.

```sh
shasum -a 256 -c SHA256SUMS
node scripts/generate.mjs
node --test --test-reporter=spec tests/*.test.mjs
node bin/redaction-audit.mjs bench --json
git diff --check
```

The 30-case baseline is fixed. Put experimental fixtures in tests unless intentionally revising the baseline, the benchmark contract and dashboard labels together.

## Optional independent evidence

The following checks require additional local tools, excluded from the runtime and unit tests. Python 3 with Pillow, pypdf and PyMuPDF plus Poppler's pdftotext and pdftoppm check page rendering, text extraction, hidden widgets, prior revisions and decoded images. The UI check uses a locally installed Playwright with Chromium and Python with Pillow for pixel counts. Provide Playwright on the local Node module path. No browser download is performed by the script.

```sh
python3 -B scripts/crosscheck.py
node scripts/browser-check.cjs
```

The UI check starts a temporary loopback server for a smoke check, then opens the file offline. It uses a single owned browser context, replaces the recorded screenshots and browser report, closes the server and confirms connection refusal. Use a separate checkout to preserve the original evidence.

## Local release checks

The maintainer should review staged paths, rebuild from a clean tree, check the test count and inspect the changes before updating the manifest. Stage intended files first. Use a POSIX shell and a local Node runtime.

```sh
node scripts/checksums.mjs
shasum -a 256 -c SHA256SUMS
git diff --cached --check
```

The checksum list covers tracked public files other than itself. It detects changes relative to this snapshot and provides no independent proof of authorship. Never attach live documents to a patch. If a release is in doubt, stop using it, restore a previously reviewed copy and rerun verification. No automatic update or migration runs.
