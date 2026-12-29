// ref:name on the dom target: every host function the machine calls with
// (context, event) gets the machine's refs third, with each named element.
// A ref in a part is null while the part isn't shown. Each machine has its
// own refs, a machine in a list too.
import { withDocument } from '../support/dom.mjs';

export const modules = {
  './host.js': `
import { log } from './log.js';
export function focusEditor(context, event, refs) {
  refs.editor.focus();
  log.push(['focus', refs]);
}
export function readText(context, event, refs) {
  return refs.editor.value;
}
export function hasText(context, event, refs) {
  return refs.editor.value !== '';
}
export function pause(context, event, refs) {
  log.push(['pause', refs.status]);
  return 10;
}
export function scrollLog(context, event, refs) {
  log.push(['scroll', refs.status, refs.list]);
}
`,
};

export const source = `
use './host.js' { focusEditor, readText, hasText, pause, scrollLog }

machine line {
  input text

  initial state shown {
    pick => action(:select)
  }

  view {
    <li ref:row on:click={pick}>{text}</li>
  }
}

machine console {
  initial state ready {
    reset => action(focusEditor) => ready
    submit => guard(hasText) => assign(text, readText) => append(lines, spawn(line) {
      text = context.text
      :select = :selectLine
    }) => ready
    load => waiting
  }

  state waiting {
    delay(pause) => action(scrollLog) => ready
    view(status) {
      <p class="status" ref:status>Loaded</p>
    }
  }

  view {
    <textarea ref:editor></textarea>
    <ul ref:list>{lines}</ul>
    <button on:click={reset}>reset</button>
    {part(status)}
  }
}
`;

export default function run({ mod, log, clock, assert }) {
  return withDocument(document => {
    const picked = [];
    const options = { actions: { selectLine: (context, event, refs) => picked.push(refs.row) } };
    const one = mod.createConsole(options).start();
    const two = mod.createConsole(options).start();
    const [editor, list, button] = one.nodes;

    // An action, from a DOM event, gets the refs and focuses the editor.
    button.dispatch('click');
    assert.equal(document.activeElement, editor);
    const refs = log[0][1];
    assert.equal(refs.editor, editor);
    assert.equal(refs.list, list);
    assert.equal(refs.status, null);

    // Each machine has its own.
    two.send('reset');
    assert.equal(document.activeElement, two.nodes[0]);
    assert.notEqual(two.nodes[0], editor);
    assert.notEqual(log[1][1], refs);

    // Guards and assign functions get them too; a machine in a list gets
    // its own, as do the functions it is given.
    one.send('submit');
    assert.equal(one.context.lines, undefined);
    editor.value = 'hello';
    one.send('submit');
    editor.value = 'again';
    one.send('submit');
    assert.equal(one.context.text, 'again');
    const [first, second] = one.context.lines;
    first.nodes[0].dispatch('click');
    second.nodes[0].dispatch('click');
    assert.deepEqual(picked, [first.nodes[0], second.nodes[0]]);
    assert.equal(first.nodes[0].textContent, 'hello');

    // A ref in a part is the element while it is shown, and null before and
    // after. The delay's function runs as the part is shown.
    one.send('load');
    const status = one.nodes[3];
    assert.equal(status.localName, 'p');
    assert.deepEqual(log[2], ['pause', status]);
    clock.tick(10);
    assert.deepEqual(log[3], ['scroll', null, list]);
    assert.equal(one.state, 'ready');
    one.send('reset');
    assert.equal(log[4][1].status, null);
    one.send('load');
    assert.deepEqual(log[5], ['pause', status]);
  });
}
