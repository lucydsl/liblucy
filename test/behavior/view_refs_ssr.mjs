// ref:name on a server: host functions still get the refs, and every one
// is null, as a server has no elements. ref: isn't in the HTML.
export const target = 'ssr';

export const modules = {
  './host.js': `
import { log } from './log.js';
export function focusEditor(context, event, refs) {
  log.push(refs);
}
`,
};

export const source = `
use './host.js' { focusEditor }

machine editor {
  initial state ready {
    reset => action(focusEditor) => ready
    open => opened
  }

  state opened {
    view(more) {
      <p ref:more>More</p>
    }
  }

  view {
    <textarea ref:editor></textarea>
    {part(more)}
  }
}
`;

export default function run({ mod, log, assert }) {
  const editor = mod.createEditor().start();
  editor.send('reset');
  assert.deepEqual(log[0], { editor: null, more: null });
  editor.send('open');
  assert.equal(editor.render(), '<textarea></textarea><p>More</p>');
  assert.deepEqual(log[0], { editor: null, more: null });
}
