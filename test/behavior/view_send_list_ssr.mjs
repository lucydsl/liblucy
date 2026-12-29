// The ssr target: a send to every machine in a list changes what each of
// them renders, in render()'s HTML.
export const target = 'ssr';

export { source } from './view_send_list.mjs';

export default function run({ mod, assert }) {
  const book = mod.createNotebook().start();
  book.send('runAll');
  assert.equal(book.render(), '<button>Run all</button><ol></ol>');
  for(const source of ['a', 'b']) {
    book.send({ type: 'add', data: source });
  }
  book.send('runAll');
  assert.equal(book.render(), '<button>Run all</button><ol><li>a: running</li><li>b: running</li></ol>');
  book.send('clearAll');
  assert.equal(book.render(), '<button>Run all</button><ol><li>a: idle</li><li>b: idle</li></ol>');
  book.stop();
}
