import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleSongDeleteKeyUp, handleSongItemKeyDown } from '../src/utils/songListKeys.ts';

const item = { tagName: 'DIV' } as unknown as EventTarget;
const deleteButton = { tagName: 'BUTTON' } as unknown as EventTarget;

/** A key event as the Sidebar song item sees it: `target` is where the key was pressed. */
function keyEvent(key: string, target: EventTarget, currentTarget: EventTarget = item) {
  const e = {
    key,
    target,
    currentTarget,
    prevented: false,
    preventDefault() {
      e.prevented = true;
    },
  };
  return e;
}

function pressOnItem(key: string, target: EventTarget) {
  const e = keyEvent(key, target);
  let selected = 0;
  handleSongItemKeyDown(e, () => selected++);
  return { selected, prevented: e.prevented };
}

describe('sidebar song list keys', () => {
  it('picks a focused song with Enter', () => {
    assert.deepEqual(pressOnItem('Enter', item), { selected: 1, prevented: true });
  });

  it('leaves Space on a focused song to the sustain pedal', () => {
    // Not prevented here: the window handler prevents it and presses the pedal.
    assert.deepEqual(pressOnItem(' ', item), { selected: 0, prevented: false });
  });

  it('does not load the song when Enter or Space bubbles up from its delete button', () => {
    assert.deepEqual(pressOnItem('Enter', deleteButton), { selected: 0, prevented: false });
    assert.deepEqual(pressOnItem(' ', deleteButton), { selected: 0, prevented: false });
  });

  it('cancels the click a released Space would give the delete button, but not Enter', () => {
    const space = keyEvent(' ', deleteButton, deleteButton);
    handleSongDeleteKeyUp(space);
    assert.equal(space.prevented, true);
    const enter = keyEvent('Enter', deleteButton, deleteButton);
    handleSongDeleteKeyUp(enter);
    assert.equal(enter.prevented, false);
  });
});
