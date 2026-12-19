import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PianoTierId, PianoTierState } from '../src/types/music.ts';
import {
  PianoTierController,
  pianoTierHint,
  type PianoTierView,
} from '../src/utils/pianoTiers.ts';

const DIR = 'C:\\data\\soundfonts';

function makeState(
  change: Partial<PianoTierState> = {},
  installed: PianoTierId[] = ['plus', 'pro', 'ultra'],
): PianoTierState {
  return {
    tiers: (['plus', 'pro', 'ultra'] as const).map((id) => ({
      id,
      name: id,
      installed: installed.includes(id),
    })),
    active: 'plus',
    loading: null,
    error: null,
    customName: null,
    soundfontDir: DIR,
    ...change,
  };
}

async function setup(initial: PianoTierState | null) {
  const calls: PianoTierId[] = [];
  const env = {
    current: initial,
    view: { state: null, missing: null } as PianoTierView,
    calls,
    emit: (_state: PianoTierState) => {},
    unlistened: 0,
    get: async () => env.current,
    set: async (id: PianoTierId): Promise<PianoTierState | null> => {
      calls.push(id);
      env.current = { ...env.current!, loading: id, error: null };
      env.emit(env.current);
      return env.current;
    },
  };
  const controller = new PianoTierController(
    {
      get: () => env.get(),
      set: (id) => env.set(id),
      listen: async (cb) => {
        env.emit = cb;
        return () => env.unlistened++;
      },
    },
    (view) => {
      env.view = view;
    },
  );
  await controller.start();
  return { env, controller };
}

describe('PianoTierController', () => {
  it('switches and follows backend events to the end', async () => {
    const { env, controller } = await setup(makeState());
    await controller.select('pro');
    assert.deepEqual(env.calls, ['pro']);
    assert.equal(env.view.state?.loading, 'pro');
    assert.equal(env.view.state?.active, 'plus');
    env.emit(makeState({ active: 'pro' }));
    assert.equal(env.view.state?.active, 'pro');
    assert.equal(pianoTierHint(env.view), null);
  });

  it('does not go back to loading when the reply arrives after the finished event', async () => {
    const { env, controller } = await setup(makeState());
    env.set = async () => {
      env.emit(makeState({ loading: 'pro' }));
      env.emit(makeState({ active: 'pro' }));
      return makeState({ loading: 'pro' });
    };
    await controller.select('pro');
    assert.equal(env.view.state?.loading, null);
    assert.equal(env.view.state?.active, 'pro');
  });

  it('ignores a startup reply older than an event', async () => {
    const { env, controller } = await setup(makeState());
    env.get = async () => {
      env.emit(makeState({ active: 'ultra' }));
      return makeState({ loading: 'ultra' });
    };
    await controller.refresh();
    assert.equal(env.view.state?.active, 'ultra');
    assert.equal(env.view.state?.loading, null);
  });

  it('explains a missing tier without asking the backend to load it', async () => {
    const { env, controller } = await setup(makeState({}, ['plus']));
    await controller.select('pro');
    assert.deepEqual(env.calls, []);
    assert.deepEqual(pianoTierHint(env.view), {
      kind: 'missing',
      id: 'pro',
      file: 'piano-pro.sf2',
      dir: DIR,
    });
    await controller.select('plus');
    assert.equal(pianoTierHint(env.view), null);
  });

  it('loads a tier whose file was added after the app started', async () => {
    const { env, controller } = await setup(makeState({}, ['plus']));
    await controller.select('pro');
    env.current = makeState({}, ['plus', 'pro']);
    await controller.select('pro');
    assert.deepEqual(env.calls, ['pro']);
    assert.equal(env.view.missing, null);
  });

  it('lets the last click win over a slower check of a missing tier', async () => {
    const { env, controller } = await setup(makeState({ active: 'ultra' }, ['plus', 'ultra']));
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    env.get = async () => {
      await gate;
      return env.current;
    };
    const slow = controller.select('pro');
    await controller.select('plus');
    release();
    await slow;
    assert.deepEqual(env.calls, ['plus']);
    assert.equal(env.view.missing, null);
  });

  it('skips repeat clicks but allows cancelling a load and retrying an error', async () => {
    const { env, controller } = await setup(makeState());
    await controller.select('plus');
    assert.deepEqual(env.calls, []);
    await controller.select('pro');
    await controller.select('pro');
    await controller.select('plus');
    assert.deepEqual(env.calls, ['pro', 'plus']);
    env.emit(makeState({ error: '已切换，但无法保存选择。' }));
    await controller.select('plus');
    assert.deepEqual(env.calls, ['pro', 'plus', 'plus']);
  });

  it('stays empty without a backend and stops updating after dispose', async () => {
    const { env, controller } = await setup(null);
    await controller.select('pro');
    assert.deepEqual(env.calls, []);
    assert.equal(env.view.state, null);
    controller.dispose();
    assert.equal(env.unlistened, 1);
    env.emit(makeState());
    assert.equal(env.view.state, null);
  });
});

describe('pianoTierHint', () => {
  const hint = (change: Partial<PianoTierState>) =>
    pianoTierHint({ state: makeState(change), missing: null });

  it('shows the folder only for sound file errors', () => {
    const file = '无法读取 piano-pro.sf2，请检查文件是否完整、版本是否正确。';
    assert.deepEqual(hint({ error: file }), { kind: 'error', message: file, dir: DIR });
    const device = '声音输出已停止，请重启应用。';
    assert.deepEqual(hint({ error: device }), { kind: 'error', message: device, dir: null });
  });

  it('names the custom sound, and loading takes over from it', () => {
    const custom = { active: 'custom', customName: 'piano.sf2' } as const;
    assert.deepEqual(hint(custom), { kind: 'custom', name: 'piano.sf2' });
    assert.deepEqual(hint({ ...custom, loading: 'pro' }), { kind: 'loading', id: 'pro' });
  });
});
