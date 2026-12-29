// A view's button that sends to every machine in a list (a notebook's Run
// all), on the dom target and the ssr one: each machine's view follows what
// it does with the event, and the parent's view is untouched by the send.
import { withDocument } from '../support/dom.mjs';

export const source = `
machine cell {
  input source
  input status = 'idle'

  event run
  event clear

  initial state idle {
    run => assign(status, 'running') => running
  }

  state running {
    clear => assign(status, 'idle') => idle
  }

  view {
    <li>{source}: {status}</li>
  }
}

machine notebook {
  initial state ready {
    add => append(cells, spawn(cell) { source = event.data })
    runAll => send(cells, run)
    clearAll => send(cells, clear)
  }

  view {
    <button on:click={runAll}>Run all</button>
    <ol>{cells}</ol>
  }
}
`;

export default function run({ mod, assert }) {
  return withDocument(() => {
    const book = mod.createNotebook().start();
    const [button, list] = book.nodes;
    // Nothing in the list yet: the click sends nothing.
    button.dispatch('click');
    assert.equal(list.textContent, '');
    for(const source of ['1 + 1', 'x']) {
      book.send({ type: 'add', data: source });
    }
    assert.equal(list.textContent, '1 + 1: idlex: idle');
    button.dispatch('click');
    assert.deepEqual(book.context.cells.map(cell => cell.state), ['running', 'running']);
    assert.equal(list.textContent, '1 + 1: runningx: running');
    book.send('clearAll');
    assert.equal(list.textContent, '1 + 1: idlex: idle');
    book.stop();
  });
}
