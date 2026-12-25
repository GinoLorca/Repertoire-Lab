// Black outlines on the squares (Settings, Appearance): src/lib/theme.js paints them on <html> with the rest of the
// look, on any theme, and src/lib/arcadeLook.js hands them to Game Review. Absent is off, and stays absent: a default in
// settingsDefaults.js would rewrite every device's settings at its next sync.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { applySkin, applySquareOutlines, squareOutlinesOn } from '../src/lib/theme.js';
import { SKINS } from '../src/lib/skins.js';
import { DEFAULT_SETTINGS } from '../src/lib/settingsDefaults.js';

// arcadeLook.js's hook reads the store; currentLook doesn't (as in arcadeLook.test.mjs).
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../store' && context.parentURL?.endsWith('/src/lib/arcadeLook.js')) {
      return { url: 'data:text/javascript,export const useStore = () => ({ state: { settings: {} } });', shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { currentLook } = await import('../src/lib/arcadeLook.js');

const camel = (a) => a.replace(/^data-/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase());
function page(dataset = {}) {
  const root = {
    dataset,
    classList: { toggle() {} },
    style: { setProperty() {}, removeProperty() {} },
    removeAttribute: (a) => { delete dataset[camel(a)]; },
  };
  globalThis.document = { documentElement: root, querySelector: () => null };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  return dataset;
}
afterEach(() => { delete globalThis.document; delete globalThis.getComputedStyle; });

test('off unless switched on, and no default is written into anyone’s settings', () => {
  assert.equal('squareOutlines' in DEFAULT_SETTINGS, false);
  for (const s of [undefined, null, {}, DEFAULT_SETTINGS, { squareOutlines: false }, { squareOutlines: null }]) {
    assert.equal(squareOutlinesOn(s), false);
  }
  assert.equal(squareOutlinesOn({ squareOutlines: true }), true);
});

test('painted with every theme and with Custom, light and dark, and taken off again', () => {
  for (const skin of ['custom', ...Object.keys(SKINS)]) {
    for (const theme of ['light', 'dark']) {
      const on = page();
      applySkin({ skin, squareOutlines: true }, theme);
      assert.equal(on.sqLines, 'black', `${skin} ${theme}`);
      applySkin({ skin }, theme);
      assert.equal('sqLines' in on, false, `${skin} ${theme} off`);
    }
  }
});

test('the switch paints on its own, touching nothing else of the look', () => {
  const d = page({ skin: 'felt', theme: 'dark', pset: 'default' });
  applySquareOutlines({ squareOutlines: true });
  assert.deepEqual(d, { skin: 'felt', theme: 'dark', pset: 'default', sqLines: 'black' });
  applySquareOutlines({ squareOutlines: false });
  assert.deepEqual(d, { skin: 'felt', theme: 'dark', pset: 'default' });
});

test('Game Review is told, on or off, on every theme', () => {
  for (const skin of ['felt', 'bauhaus', 'custom']) {
    page({ skin, theme: 'dark', pset: 'default' });
    assert.equal(currentLook({ skin, squareOutlines: true }).squareLines, true, skin);
    assert.equal(currentLook({ skin }).squareLines, false, skin);
  }
});

test('the line is Bauhaus’s, inside the square, and below every theme’s own rule', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const rule = css.match(/:where\(:root\[data-sq-lines="black"\]\) \[data-square\] \{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /outline: 1px solid #0a0a0a;/);
  assert.match(rule, /outline-offset: -1px;/);
  assert.match(css, /:root\[data-skin="bauhaus"\] \{ --board-rule: #0a0a0a; \}/);
});
