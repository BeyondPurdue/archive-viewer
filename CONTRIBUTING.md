# Contributing to Archive Viewer

Thanks for considering a contribution. The project is small and moves in deliberate steps.

## Ground rules

1. **Read-only.** The tools only read archive files. No feature may write to a source file or to a plant system.
2. **No plant data.** Never commit or attach real archive files, signal lists, plant names or screenshots of real data. Use the synthetic demo (`tools/make-demo.mjs`) for tests and bug reports.
3. **No vendor names.** Use descriptive terms such as "legacy DCS" or "archive disk" in code, comments and documentation.
4. **Proof for decoding changes.** A change to the record layout or a value type must come with a test on synthetic data and a note on how it was checked against a real file (without sharing the file).
5. **KISS and small PRs.** One concern per PR.

## Reporting bugs

Open an issue with the command you ran, the error text, your OS and Node.js version, and the file size and header (first 7 bytes) of the archive file. No real data.

## Pull request checklist

- [ ] `npm test` passes.
- [ ] New behaviour is covered by a test on synthetic data.
- [ ] No plant data and no vendor names anywhere.

## Licensing

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](LICENSE).
