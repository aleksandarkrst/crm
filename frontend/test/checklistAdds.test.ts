// The checklist's Add field (CD-569): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addQueue, putBack, textsToAdd } from '../src/store/checklistAdds.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));

/** A fake API: each send waits until the test answers it, so the order of the answers is the test's. */
function fakeApi() {
  const sent: string[] = [];
  const answers: ((ok: boolean) => void)[] = [];
  const send = (text: string) =>
    new Promise<boolean>((resolve) => {
      sent.push(text);
      answers.push(resolve);
    });
  const answer = async (ok: boolean) => {
    answers.shift()!(ok);
    await tick();
  };
  return { sent, send, answer };
}

describe('the checklist add queue', () => {
  it('sends one add at a time, in the order typed', async () => {
    const api = fakeApi();
    const lost: string[][] = [];
    const q = addQueue((l) => lost.push(l));
    void q.push(['A'], api.send);
    void q.push(['B'], api.send);
    await tick();
    assert.deepEqual(api.sent, ['A'], 'B waits for A');
    await api.answer(true);
    assert.deepEqual(api.sent, ['A', 'B']);
    await api.answer(true);
    assert.deepEqual(lost, []);
  });

  it('two adds in a row refused: the second is not sent, and both come back in order (the reviewer on #279)', async () => {
    const api = fakeApi();
    const lost: string[][] = [];
    const q = addQueue((l) => lost.push(l));
    void q.push(['A'], api.send);
    const done = q.push(['B'], api.send);
    await tick();
    await api.answer(false);
    await done;
    assert.deepEqual(api.sent, ['A'], 'B is not sent once A is refused');
    assert.deepEqual(lost, [['A', 'B']]);
  });

  it('a refusal later in the run keeps what was added and gives back the rest', async () => {
    const api = fakeApi();
    const lost: string[][] = [];
    const q = addQueue((l) => lost.push(l));
    void q.push(['A'], api.send);
    void q.push(['B'], api.send);
    const done = q.push(['C'], api.send);
    await tick();
    await api.answer(true);
    await api.answer(false);
    await done;
    assert.deepEqual(api.sent, ['A', 'B']);
    assert.deepEqual(lost, [['B', 'C']]);
  });

  it('a new run after a refused one is sent again', async () => {
    const api = fakeApi();
    const lost: string[][] = [];
    const q = addQueue((l) => lost.push(l));
    const first = q.push(['A'], api.send);
    await tick();
    await api.answer(false);
    await first;
    const second = q.push(['A', 'B'], api.send);
    await tick();
    await api.answer(true);
    await api.answer(true);
    await second;
    assert.deepEqual(api.sent, ['A', 'A', 'B']);
    assert.deepEqual(lost, [['A']]);
  });
});

describe('the Add field', () => {
  it('puts the first text not added in an empty field and keeps the rest pending', () => {
    assert.deepEqual(putBack({ draft: '', pending: [] }, ['A', 'B', 'C']), { draft: 'A', pending: ['B', 'C'] });
  });

  it('keeps what is being typed, and everything not added waits under it', () => {
    assert.deepEqual(putBack({ draft: 'D', pending: [] }, ['A', 'B']), { draft: 'D', pending: ['A', 'B'] });
  });

  it('puts back before what already waits; nothing lost changes nothing', () => {
    assert.deepEqual(putBack({ draft: '', pending: ['Z'] }, ['A']), { draft: 'A', pending: ['Z'] });
    assert.deepEqual(putBack({ draft: 'x', pending: [] }, []), { draft: 'x', pending: [] });
  });

  it('Enter sends the typed text, then the pending ones; blanks are left out', () => {
    assert.deepEqual(textsToAdd({ draft: ' A ', pending: ['B', ' '] }), ['A', 'B']);
    assert.deepEqual(textsToAdd({ draft: '', pending: ['B'] }), ['B']);
    assert.deepEqual(textsToAdd({ draft: '  ', pending: [] }), []);
  });
});
