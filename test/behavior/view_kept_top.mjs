// A kept machine at the top of a view: the view starts with a marker, and
// its nodes, read when asked for, have the kept machine's as they are now.
import { withDocument } from '../support/dom.mjs';

export const source = `
machine badge {
  input text

  initial state shown {}

  view {
    <b>{text}</b>
    <i>!</i>
  }
}

machine card {
  initial state ready {
    set => assign(badge, spawn(badge) { text = event.data })
    clear => stop(badge)
  }

  view {
    {badge}
    <p>after</p>
  }
}
`;

const names = card => card.nodes.filter(node => node.nodeType === 1).map(node => node.localName);

export default function run({ mod, assert }) {
  return withDocument(document => {
    const card = mod.createCard().start();
    const root = document.createElement('div');
    root.append(card.dom);
    assert.deepEqual(names(card), ['p']);
    card.send({ type: 'set', data: 'new' });
    assert.deepEqual(names(card), ['b', 'i', 'p']);
    assert.equal(root.innerHTML.replace(/<!---->/g, ''), '<b>new</b><i>!</i><p>after</p>');
    card.send({ type: 'set', data: 'newer' });
    assert.equal(root.innerHTML.replace(/<!---->/g, ''), '<b>newer</b><i>!</i><p>after</p>');
    assert.equal(card.nodes.filter(node => node.nodeType === 1).length, 3);
    card.send('clear');
    assert.deepEqual(names(card), ['p']);
    assert.equal(root.innerHTML.replace(/<!---->/g, ''), '<p>after</p>');
  });
}
