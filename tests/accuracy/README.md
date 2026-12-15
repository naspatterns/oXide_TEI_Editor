# Validation accuracy harness

`accuracy.test.ts` checks that oXide's diagnostics are **true**, not just that
the validator behaves as coded. Ground truth comes from a real RELAX NG
validator (`xmllint --relaxng`, libxml2) and the official TEI schemas in
`tests/fixtures/rng/`.

| Metric | Meaning | Gate |
|---|---|---|
| Precision | a valid document yields **0** diagnostics | hard failure |
| Recall | an injected error yields ≥ 1 diagnostic | ratchet (`detected` in `fixtures.ts`) |

Current recall: 8 of 11 injected errors. The three known gaps (element order,
stray character data, repetition beyond a maximum) need a grammar-based
validator and are tracked as `KNOWN GAP` tests.

## Re-verifying ground truth

```bash
ACCURACY_DUMP_DIR=/tmp/oxide-accuracy npx vitest run tests/accuracy
for f in /tmp/oxide-accuracy/*.xml; do
  xmllint --noout --relaxng tests/fixtures/rng/tei_all.rng "$f"
done
```

`valid-*.xml` must validate (`valid-rich-all.xml` against `tei_all.rng` only);
every `invalid-*.xml` must fail. Do this whenever you edit `fixtures.ts`.

## Your own schema and documents (private)

`tests/accuracy/local/` is gitignored. Drop a project there and the harness
picks it up automatically:

```
tests/accuracy/local/<project>/schema.rng
tests/accuracy/local/<project>/valid/*.xml    # documents xmllint/jing accept
```

Each document must produce zero diagnostics with `schema.rng`. Confirm validity
with a real validator first — the harness trusts the folder name.
