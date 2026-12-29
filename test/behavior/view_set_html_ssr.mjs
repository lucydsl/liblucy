// set:html={key} in render(): a string is written as it is, unescaped,
// null and undefined write nothing, and anything else, which a server
// can't show, is an error from render() that names the binding.
export const target = 'ssr';

export const source = `
machine cell {
  initial state editing {
    show => assign(code, event.data) => editing
  }

  view {
    <pre class="code" set:html={code}></pre>
    <p set:html={note.html}></p>
  }
}
`;

export default function run({ mod, assert }) {
  const cell = mod.createCell({ context: { code: '<b>bold</b> & <i>raw</i>' } }).start();
  assert.equal(cell.render(), '<pre class="code"><b>bold</b> & <i>raw</i></pre><p></p>');
  cell.send({ type: 'show', data: null });
  assert.equal(cell.render(), '<pre class="code"></pre><p></p>');

  cell.send({ type: 'show', data: { nodeType: 1 } });
  assert.throws(() => cell.render(), {
    name: 'TypeError',
    message: 'render(): set:html={code} has to be a string of HTML on the server, not an object.',
  });
  cell.send({ type: 'show', data: 42 });
  assert.throws(() => cell.render(), /set:html=\{code\} has to be a string of HTML on the server, not a number\./);

  const other = mod.createCell({ context: { code: '', note: { html: false } } }).start();
  assert.throws(() => other.render(), /set:html=\{note\.html\} has to be a string of HTML on the server, not a boolean\./);
}
