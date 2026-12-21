import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isSelectTypeahead, isSongActivateKey, isTextEntryTarget } from '../src/utils/keyboardTarget.ts';

const target = (props: object) => props as unknown as EventTarget;

describe('keyboard target', () => {
  it('keeps piano keys alive after a slider, dropdown or button takes focus', () => {
    for (const el of [
      { tagName: 'INPUT', type: 'range' },
      { tagName: 'INPUT', type: 'checkbox' },
      { tagName: 'SELECT', type: 'select-one' },
      { tagName: 'BUTTON', type: 'button' },
      { tagName: 'BODY' },
    ]) {
      assert.equal(isTextEntryTarget(target(el)), false, JSON.stringify(el));
    }
    assert.equal(isTextEntryTarget(null), false);
  });

  it('ignores piano keys while text is being typed', () => {
    for (const el of [
      { tagName: 'INPUT', type: 'text' },
      { tagName: 'INPUT', type: 'search' },
      { tagName: 'INPUT', type: 'number' },
      { tagName: 'TEXTAREA', type: 'textarea' },
      { tagName: 'DIV', isContentEditable: true },
    ]) {
      assert.equal(isTextEntryTarget(target(el)), true, JSON.stringify(el));
    }
  });

  it('blocks dropdown typeahead but not navigation, shortcuts or sliders', () => {
    const press = (tagName: string, key: string, ctrlKey = false) =>
      isSelectTypeahead({ target: target({ tagName }), key, ctrlKey, metaKey: false, altKey: false });
    assert.equal(press('SELECT', 'a'), true);
    assert.equal(press('SELECT', ' '), true);
    for (const key of ['ArrowDown', 'Enter', 'Tab', 'Escape']) {
      assert.equal(press('SELECT', key), false, key);
    }
    assert.equal(press('SELECT', 'a', true), false);
    assert.equal(press('INPUT', 'a'), false);
    assert.equal(press('INPUT', 'ArrowRight'), false);
  });

  it('picks a sidebar song with Enter only, so Space stays the sustain pedal', () => {
    assert.equal(isSongActivateKey('Enter'), true);
    assert.equal(isSongActivateKey(' '), false);
    assert.equal(isSongActivateKey('Spacebar'), false);
    assert.equal(isSongActivateKey('a'), false);
  });
});
