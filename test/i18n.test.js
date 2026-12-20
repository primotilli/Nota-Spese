const test = require('node:test');
const assert = require('node:assert');
const I = require('../i18n.js');

test('ogni lingua ha tutte le chiavi dell\'italiano, con gli stessi segnaposto', () => {
  const base = I.STRINGS.it;
  for (const { code } of I.LANGS) {
    const d = I.STRINGS[code];
    for (const k of Object.keys(base)) {
      assert.ok(k in d, `${code}: manca ${k}`);
      const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
      assert.strictEqual(ph(d[k]), ph(base[k]), `${code}: segnaposto diversi in ${k}`);
    }
    assert.strictEqual(Object.keys(d).length, Object.keys(base).length, `${code}: chiavi in più`);
  }
});

test('rilevamento lingua e interpolazione', () => {
  assert.strictEqual(I.detect(null, ['fr-CA', 'en']), 'fr');
  assert.strictEqual(I.detect('de', ['fr']), 'de');
  assert.strictEqual(I.detect(null, ['ko-KR']), 'en');
  assert.strictEqual(I.make('en')('people.max', { n: 10 }), 'Up to 10 people per group.');
  assert.strictEqual(I.make('it')('chiave.inesistente'), 'chiave.inesistente');
});
