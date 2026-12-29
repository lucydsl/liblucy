// set:html={key} on the dom target: a string is the element's HTML, a node
// is put in as it is, and null and undefined show nothing. It is set again,
// as a whole, right after the key is assigned, in the view and in a part.
import { withDocument } from '../support/dom.mjs';

export const source = `
machine cell {
  initial state editing {
    show => assign(code, event.data) => editing
    run => running
  }

  state running {
    done => assign(output, event.data) => editing
    view(result) {
      <div class="output" set:html={output.html}></div>
    }
  }

  view {
    <pre class="code" set:html={code}></pre>
    {part(result)}
  }
}
`;

export default function run({ mod, assert }) {
  return withDocument(document => {
    const cell = mod.createCell({ context: { code: '<b>bold</b> &amp; plain', output: { html: '<i>first</i>' } } }).start();
    const pre = cell.nodes[0];
    assert.equal(pre.outerHTML, '<pre class="code"><b>bold</b> &amp; plain</pre>');

    // A node is put in as it is: the same node, not a copy or its text.
    const svg = document.createElement('svg');
    svg.setAttribute('viewBox', '0 0 10 10');
    cell.send({ type: 'show', data: svg });
    assert.equal(pre.firstChild, svg);
    assert.equal(pre.childNodes.length, 1);

    // A string again replaces it, as a whole.
    cell.send({ type: 'show', data: '<em>again</em>' });
    assert.equal(pre.innerHTML, '<em>again</em>');
    assert.equal(svg.parentNode, null);

    // null and undefined show nothing.
    cell.send({ type: 'show', data: null });
    assert.equal(pre.innerHTML, '');
    cell.send({ type: 'show', data: '<u>u</u>' });
    cell.send({ type: 'show' });
    assert.equal(pre.innerHTML, '');

    // In a part, from a path, made with the context as it is then, and set
    // again on the next assign.
    cell.send('run');
    const output = cell.nodes[1];
    assert.equal(output.outerHTML, '<div class="output"><i>first</i></div>');
    cell.send({ type: 'done', data: { html: '<i>second</i>' } });
    assert.equal(output.innerHTML, '<i>second</i>');
    assert.equal(cell.nodes.length, 2);
    cell.send('run');
    assert.equal(cell.nodes[1], output);
    assert.equal(output.innerHTML, '<i>second</i>');
  });
}
