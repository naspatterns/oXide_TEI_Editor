import * as validator from './validator/browser.js';
import { BASE, SCHEMA } from './sample.js';

window.validator = validator; // for the tests
const $ = (id) => document.getElementById(id);
$('xml').value = BASE;
$('run').onclick = async () => {
  const r = await validator.validate($('xml').value, { schema: SCHEMA });
  $('result').textContent = r.valid ? 'valid' : `not valid (${r.checkingLevel})`;
  $('problems').textContent = r.diagnostics
    .map((d) => `${d.line}:${d.column} ${d.severity} [${d.source}] ${d.message}`)
    .join('\n');
};
