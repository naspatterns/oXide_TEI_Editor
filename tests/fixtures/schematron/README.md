# Schematron fixture set (v0.7.0)

One folder per case. Each holds:

- `rules.sch` — the rule set (plus any file it includes, e.g. `inc-pattern.sch`)
- `valid.xml` — must give **no** Schematron diagnostic (the soundness gate)
- `invalid.xml` — must give exactly the diagnostics in `expected.json`
- `expected.json` — `item` (which plan item it covers), `active` / `skipped`
  counts, the diagnostics for both documents (line, column, severity,
  message), how many checks could not run on each document
  (`notValidated`), and `crossCheck`: whether and how the verdict was
  compared with another implementation.

Run by `tests/schematronFixtures.test.ts` (jsdom) and
`e2e/schematron.spec.ts` (Chromium, every case). Cases marked
`browserOnly` depend on the document's namespace, which jsdom's XPath
cannot evaluate; `jsdomInvalid` records a jsdom bug (`name(..)` throws) next
to the browser verdict.

## Cross-check

The reference is Python lxml's ISO Schematron (`lxml.isoschematron`, the
XSLT 1.0 skeleton, lxml 6.0.2 / libxslt), run with
`scripts/schematronReference.py tests/fixtures/schematron`. It prints the
messages it reports for every `valid.xml` / `invalid.xml`.

| Case | Compared with lxml |
|---|---|
| let, abstract-rule, abstract-pattern, include, phase, roles, unicode, semantics-1, messages | same messages fired |
| anchors | same messages (lxml reports XPath locations, not columns) |
| attr-text-context | attribute rule agrees; lxml's skeleton does not visit text nodes by default, this editor does |
| let-nodes | the other assertion agrees; lxml evaluates the node-set variable, this editor skips it in an XPath 1.0 rule set (accepted false negative) |
| let-unbound, xpath1-binding | not comparable: lxml refuses the whole schema (undefined variable / unknown function); this editor skips that one assertion and lists it |
| include-missing | not comparable: lxml fails on the missing file |
| exemption | not comparable: an empty `<rule>` is not valid ISO 2006 Schematron, so lxml rejects the schema; XSLT 2/3 implementations accept it |
| union-paren | not comparable: XSLT 1.0 patterns cannot contain parentheses |
| unrelated-ns, unicode-ns | different by design: plain XSLT never matches unprefixed names in a namespaced document; this editor reads them as the document's namespace when the rule set binds no prefix to it |
| context-error, xpath2, xpath2-dynamic, semantics-2 | not cross-checked: XPath 2.0 (no XSLT 2.0 processor was available) |
