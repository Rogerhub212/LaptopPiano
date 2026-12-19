import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PianoDownloadId, PianoTierId, PianoTierState } from '../src/types/music.ts';
import {
  PianoTierController,
  formatMegabytes,
  pianoDownloadCard,
  pianoTierHint,
  type PianoTierView,
} from '../src/utils/pianoTiers.ts';

const SIZES = { plus: 0, pro: 399345188, ultra: 380604072 };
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
      sizeBytes: SIZES[id],
    })),
    active: 'plus',
    loading: null,
    error: null,
    customName: null,
    soundfontDir: DIR,
    download: null,
    downloadError: null,
    ...change,
  };
}

function progress(
  received: number,
  id: PianoDownloadId = 'pro',
  phase: 'downloading' | 'verifying' = 'downloading',
): Pick<PianoTierState, 'download'> {
  return { download: { id, received, total: SIZES[id], phase } };
}

async function setup(initial: PianoTierState | null) {
  const calls: string[] = [];
  const env = {
    current: initial,
    view: { state: null, paused: null, failed: false } as PianoTierView,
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
    download: async (id: PianoDownloadId): Promise<PianoTierState | null> => {
      calls.push(`download ${id}`);
      env.current = { ...env.current!, ...progress(0, id), downloadError: null };
      return env.current;
    },
    cancel: async (): Promise<PianoTierState | null> => {
      calls.push('cancel');
      env.current = { ...env.current!, download: null };
      return env.current;
    },
  };
  const controller = new PianoTierController(
    {
      get: () => env.get(),
      set: (id) => env.set(id),
      download: (id) => env.download(id),
      cancelDownload: () => env.cancel(),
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

  it('downloads a missing tier once and follows it until the tier is in use', async () => {
    const { env, controller } = await setup(makeState({}, ['plus']));
    await controller.download('pro');
    await controller.download('pro');
    await controller.download('ultra');
    assert.deepEqual(env.calls, ['download pro']);
    env.emit(makeState(progress(SIZES.pro, 'pro', 'verifying'), ['plus']));
    env.emit(makeState({ loading: 'pro' }, ['plus', 'pro']));
    assert.equal(pianoDownloadCard(env.view.state!), null);
    assert.deepEqual(pianoTierHint(env.view), { kind: 'loading', id: 'pro' });
    env.emit(makeState({ active: 'pro' }, ['plus', 'pro']));
    assert.equal(pianoTierHint(env.view), null);
  });

  it('still switches between installed tiers while another one downloads', async () => {
    const { env, controller } = await setup(makeState({}, ['plus', 'ultra']));
    await controller.download('pro');
    await controller.select('ultra');
    assert.deepEqual(env.calls, ['download pro', 'ultra']);
    assert.equal(env.view.state?.download?.id, 'pro');
  });

  it('explains how to go on after cancelling, until the next click', async () => {
    const { env, controller } = await setup(makeState({}, ['plus']));
    await controller.cancelDownload();
    assert.deepEqual(env.calls, []);
    await controller.download('pro');
    await controller.cancelDownload();
    assert.equal(env.view.state?.download, null);
    assert.deepEqual(pianoTierHint(env.view), { kind: 'paused', id: 'pro' });
    await controller.download('pro');
    assert.equal(env.view.paused, null);
    assert.deepEqual(env.calls, ['download pro', 'cancel', 'download pro']);
  });

  it('does not get stuck when a progress event overtakes the reply to cancel', async () => {
    const { env, controller } = await setup(makeState(progress(50), ['plus']));
    env.cancel = async () => {
      env.emit(makeState(progress(60), ['plus']));
      env.current = makeState({}, ['plus']);
      return env.current;
    };
    await controller.cancelDownload();
    assert.equal(env.view.state?.download, null);
    assert.deepEqual(pianoTierHint(env.view), { kind: 'paused', id: 'pro' });
  });

  it('does not claim a stop when the tier was finished first or cancelling failed', async () => {
    const { env, controller } = await setup(makeState(progress(50), ['plus']));
    env.cancel = async () => {
      throw new Error('ipc');
    };
    await assert.rejects(controller.cancelDownload(), /ipc/);
    assert.equal(env.view.paused, null);
    env.cancel = async () => makeState({ active: 'pro' }, ['plus', 'pro']);
    await controller.cancelDownload();
    assert.equal(pianoTierHint(env.view), null);
  });

  it('lets a later click win over a download that finds the file already there', async () => {
    const { env, controller } = await setup(makeState({}, ['plus']));
    let reply = (_state: PianoTierState) => {};
    env.download = () => new Promise((resolve) => (reply = resolve));
    const download = controller.download('pro');
    const back = controller.select('plus');
    assert.deepEqual(env.calls, ['plus']);
    env.current = makeState({}, ['plus', 'pro']);
    reply(makeState({ loading: 'pro' }, ['plus', 'pro']));
    await Promise.all([download, back]);
    assert.equal(env.view.state?.loading, null);
    assert.equal(env.view.state?.active, 'plus');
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
        download: async () => null,
        cancelDownload: async () => null,
        listen: async () => {
          if (++listens === 1) throw new Error('listen');
          return () => {};
        },
      },
      (next) => (view = next),
    );
    await controller.start();
    assert.deepEqual(view, { state: null, paused: null, failed: true });
    await controller.start();
    assert.deepEqual([listens, gets], [2, 1]);
    assert.deepEqual(view, { state: null, paused: null, failed: true });
    await controller.start();
    assert.deepEqual([listens, gets], [2, 2]);
    assert.deepEqual(view, { state: makeState(), paused: null, failed: false });
  });

  it('stays empty without a backend and stops updating after dispose', async () => {
    const { env, controller } = await setup(null);
    await controller.select('pro');
    await controller.download('pro');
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
    pianoTierHint({ state: makeState(change), paused: null, failed: false });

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

describe('pianoDownloadCard', () => {
  const card = (change: Partial<PianoTierState>, installed: PianoTierId[] = ['plus']) =>
    pianoDownloadCard(makeState(change, installed));

  it('rounds progress down and names the tier that has to wait', () => {
    const almost = card(progress(SIZES.pro - 1));
    assert.deepEqual(almost, {
      kind: 'progress',
      id: 'pro',
      verifying: false,
      percent: 99,
      received: SIZES.pro - 1,
      total: SIZES.pro,
      waiting: 'ultra',
    });
    const last = card(progress(0, 'ultra', 'verifying'), ['plus', 'pro']);
    assert.ok(last?.kind === 'progress');
    assert.deepEqual([last.percent, last.waiting], [100, null]);
  });

  it('uses the known size when the total is missing', () => {
    const half = card({
      download: { id: 'pro', received: SIZES.pro / 2, total: 0, phase: 'downloading' },
    });
    assert.ok(half?.kind === 'progress');
    assert.equal(half.percent, 50);
  });

  it('shows a failure until a new download starts or the file is there', () => {
    const downloadError = { id: 'pro', message: '网络断了，请联网后重试。' } as const;
    assert.deepEqual(card({ downloadError }), {
      kind: 'failed',
      ...downloadError,
      file: 'piano-pro.sf2',
      dir: DIR,
    });
    assert.equal(card({ downloadError, ...progress(0) })?.kind, 'progress');
    assert.equal(card({ downloadError }, ['plus', 'pro']), null);
  });

  it('leaves errors about the sound itself visible next to a download', () => {
    const error = '声音输出已停止，请重启应用。';
    const state = makeState({ error, ...progress(1) }, ['plus']);
    const hint = pianoTierHint({ state, paused: null, failed: false });
    assert.deepEqual(hint, { kind: 'error', message: error, dir: null });
    assert.equal(pianoDownloadCard(state)?.kind, 'progress');
  });

  it('shows sizes in whole megabytes', () => {
    assert.equal(formatMegabytes(SIZES.pro), '399');
    assert.equal(formatMegabytes(SIZES.ultra), '381');
  });
});
