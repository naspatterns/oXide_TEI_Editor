"""Cross-check the Schematron fixture set against lxml's ISO Schematron.

Usage: python3 scripts/schematronReference.py tests/fixtures/schematron

Needs Python 3 with lxml (`pip install lxml`). lxml implements ISO
Schematron with the XSLT 1.0 skeleton, so it is a reference for the
XPath 1.0 cases only; see tests/fixtures/schematron/README.md for which
cases it can and cannot judge. Prints, per case, the messages lxml reports
for valid.xml and invalid.xml, or why it refused the case.
"""
import json
import os
import re
import sys

from lxml import etree, isoschematron

SVRL = {'svrl': 'http://purl.oclc.org/dsdl/svrl'}


def messages(report):
    fired = report.xpath('//svrl:failed-assert | //svrl:successful-report', namespaces=SVRL)
    return sorted(re.sub(r'\s+', ' ', ''.join(f.xpath('svrl:text//text()', namespaces=SVRL))).strip() for f in fired)


def main(root):
    out = {}
    for name in sorted(os.listdir(root)):
        folder = os.path.join(root, name)
        if not os.path.isfile(os.path.join(folder, 'rules.sch')):
            continue
        try:
            schematron = isoschematron.Schematron(etree.parse(os.path.join(folder, 'rules.sch')), store_report=True)
        except Exception as err:  # noqa: BLE001 — report why lxml refuses the case
            out[name] = {'refused': f'{type(err).__name__}: {str(err).splitlines()[0][:120]}'}
            continue
        result = {}
        for doc in ('valid', 'invalid'):
            try:
                schematron.validate(etree.parse(os.path.join(folder, f'{doc}.xml')))
                result[doc] = messages(schematron.validation_report)
            except Exception as err:  # noqa: BLE001
                result[doc] = f'refused: {type(err).__name__}: {str(err).splitlines()[0][:120]}'
        out[name] = result
    print(json.dumps(out, indent=1, ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'tests/fixtures/schematron')
