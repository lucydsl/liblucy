// set:html={key} with hydration: the server's render() writes the HTML as
// it is, with no markers, and the browser keeps what the server rendered,
// the same nodes, until the key is assigned, which sets it as a whole.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withDocument } from '../support/dom.mjs';

export const hydrate = true;

export const source = `
machine cell {
  initial state editing {
    show => assign(code, event.data) => editing
    focus => action(:focusEditor) => editing
  }

  view {
    <pre class="code" set:html={code}></pre>
    <textarea ref:editor></textarea>
    <p set:html={note}></p>
  }
}
`;

export default async function run({ mod, assert }) {
  // The server's side, compiled here as the test compiles the browser's.
  const work = mkdtempSync(join(tmpdir(), 'lucy-behavior-ssr-'));
  let html;
  try {
    writeFileSync(join(work, 'machine.lucy'), source);
    execFileSync(process.env.LUCYC || 'bin/lucyc', ['--target', 'ssr', '--hydrate', '--out-file', join(work, 'server.js'), join(work, 'machine.lucy')]);
    const server = await import(pathToFileURL(join(work, 'server.js')));
    html = server.createCell({ context: { code: '<b>from the server</b>', note: '<i>note</i>' } }).start().render();
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  assert.equal(html, '<pre class="code"><b>from the server</b></pre><textarea></textarea><p><i>note</i></p>');

  await withDocument(document => {
    const root = document.createElement('div');
    root.innerHTML = html;
    const [pre, textarea, p] = root.childNodes;
    const bold = pre.firstChild;
    let got = null;
    const cell = mod.createCell({
      hydrate: root,
      context: { code: 'not used until assigned', note: 'not used' },
      actions: { focusEditor: (context, event, refs) => { got = refs; refs.editor.focus(); } },
    }).start();
    // Kept: the same nodes the server rendered.
    assert.equal(pre.firstChild, bold);
    assert.equal(pre.innerHTML, '<b>from the server</b>');
    assert.equal(p.innerHTML, '<i>note</i>');
    // The refs are the server's elements.
    cell.send('focus');
    assert.equal(got.editor, textarea);
    assert.equal(document.activeElement, textarea);
    // The next assign sets it as a whole.
    cell.send({ type: 'show', data: '<em>new</em>' });
    assert.equal(pre.innerHTML, '<em>new</em>');
    assert.equal(bold.parentNode, null);
    assert.equal(p.innerHTML, '<i>note</i>');
  });
}
