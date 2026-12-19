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
    view: { state: null, missing: null, failed: false } as PianoTierView,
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
      error: null,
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

  /** A backend that has received the clicks but not answered any of them yet. */
  async function setupSlow() {
    const { env, controller } = await setup(makeState());
    const replies: {
      resolve: (state: PianoTierState) => void;
      reject: (err: Error) => void;
    }[] = [];
    env.set = (id) => {
      env.calls.push(id);
      return new Promise((resolve, reject) => replies.push({ resolve, reject }));
    };
    return { env, controller, replies };
  }

  it('sends a click back to the current tier before the first switch is answered', async () => {
    const { env, controller, replies } = await setupSlow();
    const first = controller.select('pro');
    const second = controller.select('plus');
    assert.deepEqual(env.calls, ['pro', 'plus']);
    // Replies may arrive out of order; the older one must not bring "loading" back.
    replies[1].resolve(makeState());
    await second;
    replies[0].resolve(makeState({ loading: 'pro' }));
    await first;
    assert.equal(env.view.state?.active, 'plus');
    assert.equal(env.view.state?.loading, null);
  });

  it('sends every change of mind but not a repeat of the unanswered click', async () => {
    const { env, controller, replies } = await setupSlow();
    const clicks = (['pro', 'pro', 'plus', 'plus', 'pro'] as const).map((id) =>
      controller.select(id),
    );
    assert.deepEqual(env.calls, ['pro', 'plus', 'pro']);
    replies.forEach((reply) => reply.resolve(makeState({ loading: 'pro' })));
    await Promise.all(clicks);
    assert.equal(env.view.state?.loading, 'pro');
    env.emit(makeState({ active: 'pro' }));
    await controller.select('pro');
    assert.deepEqual(env.calls, ['pro', 'plus', 'pro']);
  });

  it('is not misled by a late event from the switch that was cancelled', async () => {
    const { env, controller, replies } = await setupSlow();
    const first = controller.select('pro');
    const second = controller.select('plus');
    env.emit(makeState({ loading: 'pro' }));
    replies[0].resolve(makeState({ loading: 'pro' }));
    replies[1].resolve(makeState());
    await Promise.all([first, second]);
    // The event for the second click is still on its way, so the view says "loading pro".
    const third = controller.select('pro');
    assert.deepEqual(env.calls, ['pro', 'plus', 'pro']);
    replies[2].resolve(makeState({ loading: 'pro' }));
    await third;
  });

  it('sends the click again after a request failed', async () => {
    const { env, controller, replies } = await setupSlow();
    const first = controller.select('pro');
    const second = controller.select('plus');
    replies[1].reject(new Error('ipc'));
    await assert.rejects(second, /ipc/);
    const third = controller.select('plus');
    assert.deepEqual(env.calls, ['pro', 'plus', 'plus']);
    replies[0].resolve(makeState({ loading: 'pro' }));
    replies[2].resolve(makeState());
    await Promise.all([first, third]);
    assert.equal(env.view.state?.loading, null);
  });

  it('shows a load error that arrives while a missing tier is explained', async () => {
    const { env, controller } = await setup(makeState({}, ['plus', 'pro']));
    await controller.select('pro');
    await controller.select('ultra');
    const before = pianoTierHint(env.view);
    assert.equal(before?.kind, 'missing');
    const error = '无法读取 piano-pro.sf2，请检查文件是否完整、版本是否正确。';
    env.emit(makeState({ error }, ['plus', 'pro']));
    assert.deepEqual(pianoTierHint(env.view), { ...before, error });
  });

  it('reports a failed start and recovers on retry with a single subscription', async () => {
    let view: PianoTierView | null = null;
    let listens = 0;
    let gets = 0;
    const controller = new PianoTierController(
      {
        get: async () => {
          if (++gets === 1) throw new Error('get');
          return makeState();
        },
        set: async () => null,
        listen: async () => {
          if (++listens === 1) throw new Error('listen');
          return () => {};
        },
      },
      (next) => (view = next),
    );
    await controller.start();
    assert.deepEqual(view, { state: null, missing: null, failed: true });
    await controller.start();
    assert.deepEqual([listens, gets], [2, 1]);
    assert.deepEqual(view, { state: null, missing: null, failed: true });
    await controller.start();
    assert.deepEqual([listens, gets], [2, 2]);
    assert.deepEqual(view, { state: makeState(), missing: null, failed: false });
  });

  it('stays empty without a backend and stops updating after dispose', async () => {
    const { env, controller } = await setup(null);
    await controller.select('pro');
    assert.deepEqual(env.calls, []);
    assert.equal(env.view.state, null);
    assert.equal(env.view.failed, false);
    controller.dispose();
    assert.equal(env.unlistened, 1);
    env.emit(makeState());
    assert.equal(env.view.state, null);
  });
});

describe('pianoTierHint', () => {
  const hint = (change: Partial<PianoTierState>) =>
    pianoTierHint({ state: makeState(change), missing: null, failed: false });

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
