# Diagnostics as data

Since oXide 0.12.0 a diagnostic says as data what its English `message` says
as text, so a program can write its own explanation without parsing messages.
The same fields are in

- the Node library (`validateDocument`, `validateFiles`, `validatePaths`),
- the browser validator (`dist-lib/browser.js`),
- the `validation` event and `getValidation` of the
  [embedding protocol](embedding-protocol.md),
- the JSON report of `oxide-validate --format json`.

SARIF output carries `code`, `element`, `parent` and `attribute` in each
result's `properties`; the lists are only in the JSON report.

Every field is optional and only added: the messages, their order and all
earlier fields are as before.

## Example

`<title kind="x">` in a schema that allows `@type` only:

```json
{
  "severity": "error",
  "source": "relaxng",
  "message": "Attribute \"kind\" is not allowed on <title>",
  "line": 4,
  "column": 12,
  "endColumn": 16,
  "code": "attribute-not-allowed",
  "element": "title",
  "parent": "titleStmt",
  "attribute": "kind",
  "value": "x",
  "expectedAttributes": ["type"]
}
```

## Fields

| field                | type         | meaning                                                                                                                                                        |
| -------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `code`               | `string`     | the kind of problem, see [below](#codes)                                                                                                                       |
| `element`            | `string`     | the element the problem is about: the one that is misplaced, incomplete or carries the attribute; for a text problem the one holding the text                  |
| `parent`             | `string`     | the parent of `element`; absent for the document element                                                                                                       |
| `otherElement`       | `string`     | with `element-conflict`: the element that excludes `element`                                                                                                   |
| `attribute`          | `string`     | the attribute                                                                                                                                                  |
| `value`              | `string`     | the wrong value or text, the repeated ID, or the reference that leads nowhere; not shortened (white space in text is collapsed)                                |
| `expectedElements`   | `string[]`   | the elements the schema allows at this place; `[]`: none                                                                                                       |
| `missingElements`    | `string[][]` | elements that must still come, as far as that is certain: each entry is one requirement, and one of its names must come. Of a sequence only the next is listed |
| `expectedAttributes` | `string[]`   | the attributes the element may have besides those it already has                                                                                               |
| `missingAttributes`  | `string[][]` | required attributes that are missing, entries as in `missingElements`                                                                                          |
| `allowedValues`      | `string[]`   | the values the schema lists by name; `""` is the empty value; for a list-valued attribute the allowed tokens. Absent when the schema lists none                |
| `allowedValuesOpen`  | `true`       | the schema also accepts values that are not listed (a datatype)                                                                                                |

The lists are complete, also where the message ends in "… (54 more)". TEI
allows some 200 elements in a paragraph, so a report with many misplaced
elements gets long: 1,000 of them take about 2 MB of JSON. In the libraries
the diagnostics of one result share their lists. The lists are frozen; copy
one before changing it.

### How names are written

As in the document, with the prefix that is declared at that place: `p`,
`tei:p`, `xml:id`. If the document declares no prefix for a namespace, the
name is `{namespace}name`, for example
`{http://www.tei-c.org/ns/Examples}egXML`. `*` stands for any name and
`{namespace}*` for any name in that namespace.

The messages show the local name only, so `xml:id` is "id" in some of them.

## Codes

A code keeps its meaning. Codes can be added in later releases: treat an
unknown one like a missing one, and fall back to `message`.

| code                      | problem                                                                           | fields besides `element` and `parent`                       |
| ------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `xml-syntax`              | not well-formed, in the words of the XML parser                                   | no names                                                    |
| `malformed-tag`           | a tag that is not written correctly                                               | no names                                                    |
| `orphan-closing-tag`      | an end tag without a start tag                                                    | no `parent`                                                 |
| `unclosed-tag`            | a start tag without an end tag                                                    | no `parent`                                                 |
| `unknown-element`         | the schema has no element of this name                                            | `expectedElements`                                          |
| `wrong-namespace`         | the schema has the name, in another namespace                                     | `expectedElements`                                          |
| `element-not-allowed`     | the element is not allowed at this place                                          | `expectedElements`                                          |
| `element-not-allowed-yet` | something else must come first                                                    | `expectedElements`                                          |
| `root-not-allowed`        | not a document element of this schema                                             | `expectedElements`                                          |
| `incomplete-content`      | the element ends before its required content                                      | `missingElements`, `expectedElements`                       |
| `element-conflict`        | two elements that exclude each other (basic level)                                | `otherElement`                                              |
| `too-few-elements`        | an element occurs too few times (basic level)                                     |                                                             |
| `too-many-elements`       | an element occurs too many times (basic level)                                    |                                                             |
| `text-not-allowed`        | text where only elements are allowed                                              | `value`, `expectedElements`                                 |
| `invalid-text`            | the text of the element is not a valid value                                      | `value`, `allowedValues`, `allowedValuesOpen`               |
| `attribute-not-allowed`   | the element has no such attribute                                                 | `attribute`, `value`, `expectedAttributes`                  |
| `invalid-attribute-value` | the attribute does not accept this value                                          | `attribute`, `value`, `allowedValues`, `allowedValuesOpen`  |
| `missing-attribute`       | a required attribute is missing                                                   | `missingAttributes`                                         |
| `duplicate-id`            | an ID that is already used                                                        | `attribute`, `value`                                        |
| `dangling-idref`          | a reference typed as IDREF to an ID that does not exist                           | `attribute`, `value`                                        |
| `dangling-pointer`        | a `#id` pointer to no `xml:id` (a reference warning)                              | `attribute`, `value`                                        |
| `malformed-uri-escape`    | `%` without two hexadecimal digits (a reference warning)                          | `attribute`, `value`                                        |
| `multiple-fragments`      | more than one `#` (a reference warning)                                           | `attribute`, `value`                                        |
| `schematron-assert`       | a Schematron assertion failed                                                     | `attribute` and `value` when the rule is about an attribute |
| `schematron-report`       | a Schematron report fired                                                         | `attribute` and `value` when the rule is about an attribute |
| `too-many-problems`       | note: the list stops after 1,000 problems                                         | no names                                                    |
| `entities-not-expanded`   | note: not checked against the schema because of the document's entities           | no names                                                    |
| `schematron-skipped`      | note: Schematron checks that could not be evaluated (`checks` says how many)      | no names                                                    |
| `schema-not-loaded`       | note: the document's schema could not be loaded, only well-formedness was checked | no names                                                    |
| `file-unreadable`         | the file could not be read                                                        | no names                                                    |

At the **basic** level (a schema the grammar compiler does not support) the
data comes from simpler tables: names have no prefix, `expectedElements` is
what the parent allows somewhere, not at this place, and some fields listed
above are missing.

## Display text in Korean and English

The browser validator exports the wording the editor uses:

```ts
import { diagnosticText, validate } from './oxide/browser.js';

const { diagnostics } = await validate(xml, { schema: rng });
diagnosticText(diagnostics[0], 'ko'); // '<title>에는 "kind" 속성을 쓸 수 없습니다'
diagnosticText(diagnostics[0], 'en'); // the message itself
```

Two kinds of text are not the validator's own and come back unchanged in both
languages: the XML parser's messages (`xml-syntax`) and the text of
Schematron rules.
