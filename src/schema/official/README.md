# Official TEI RELAX NG schemas

`tei_all.rng` and `tei_lite.rng` are unmodified copies from
https://tei-c.org/release/xml/tei/custom/schema/relaxng/ (TEI P5; the edition
is stated in the comment at the top of each file).

They are used by

- the app itself — the built-in "TEI All" / "TEI Lite" schemas validate
  against these grammars (lazy-loaded by `SchemaEngine.loadBuiltin`);
- `tests/accuracy/` — ground-truth schemas for the accuracy harness;
- `scripts/generateFromOfficialRng.ts` — source of the built-in schemas'
  child/attribute tables (`src/schema/teiLiteOfficial.ts`,
  `src/schema/teiAllOfficial.ts`).

License: © TEI Consortium, dual-licensed CC BY 3.0 / BSD 2-Clause (see the
header of each file). To refresh, download the new files, run
`npm run generate-official-rng` and `npm run test:run`.
