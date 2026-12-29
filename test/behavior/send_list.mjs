// send(key, event) to a key that append fills sends the event to every
// machine in the list, in list order, over the list as it was when the
// send ran: a machine removed or appended meanwhile is neither skipped nor
// sent to twice. The data is that of the event being handled, or a third
// argument, which a function gives once for all of them. What the
// machines send their parent meanwhile is queued, and handled after, in
// order. An empty list, or one nothing has appended to yet, gets nothing.
// A send to a key that holds one machine is as it was.
export const source = `
use './util.js' { note, stamp, makeMeddler }

machine cell {
  input id

  event run
  event label(string)
  event poke(object)
  event leave

  initial state idle {
    leave => send(parent, gone, self)
    run => action(note) => assign(runs, event.data) => send(parent, ran, self) => done
    label => assign(name)
    poke => assign(by)
  }

  state done {
    run => action(note) => assign(again, event.data)
    label => assign(name)
    poke => assign(by)
  }
}

machine notebook {
  action runAll = send(cells, run)

  initial state ready {
    @entry => assign(focused, spawn(cell) { id = 'focus' })
    add => append(cells, spawn(cell) { id = event.data })
    meddler => append(cells, spawn(makeMeddler) { id = event.data })
    runAll => runAll
    title => send(cells, label)
    rename => send(cells, label, context.title)
    named => send(cells, label, 'Untitled')
    stamped => send(cells, label, stamp)
    pokeAll => send(cells, poke, self)
    focus => send(focused, poke)
    empty => clear(cells)
    ran => action(note) => assign(lastRan) => assign(replies, :count)
    leaveAll => send(cells, leave)
    gone => action(note) => remove(cells, event.data)
  }
}
`;

export const modules = {
  './util.js': `
import { log } from './log.js';
export const note = (context, event) => {
  log.push(event.type + ' ' + (event.type === 'ran' || event.type === 'gone' ? event.data.context.id : context.id));
};
let stamps = 0;
export const stamp = () => 'stamp ' + (++stamps);
export const stampCount = () => stamps;
// A machine of the host's in the list, which, when it runs, replaces the
// parent's list behind its back: the first machine taken out and a new one
// added. The send goes on over the list it started with.
export const makeMeddler = ({ context, parent }) => {
  const machine = {
    context,
    state: 'idle',
    start() { return machine; },
    stop() { machine.state = 'stopped'; },
    send(event) {
      log.push(event.type + ' ' + context.id);
      if(event.type === 'run') {
        const cells = parent.context.cells;
        parent.context = { ...parent.context, cells: [...cells.slice(1), { context: { id: 'late' }, send() { log.push('late got it'); }, stop() {} }] };
      }
    }
  };
  return machine;
};
`
};

export default function run({ mod, helpers, log, assert }) {
  const util = helpers['./util.js'];
  const count = context => (context.replies ?? 0) + 1;

  // An empty list: nothing appended yet, then emptied.
  const none = mod.createNotebook({ assigns: { count } }).start();
  none.send('runAll');
  none.send('title');
  none.send('stamped');
  assert.equal(util.stampCount(), 1, 'a function for the data is called once, even with nobody to send to');
  assert.deepEqual(log, []);
  none.send({ type: 'add', data: 'x' });
  none.send('empty');
  assert.deepEqual(none.context.cells, []);
  none.send('runAll');
  assert.deepEqual(log, []);

  // Every machine, in list order; the replies to the parent come after,
  // in the order they were sent.
  const book = mod.createNotebook({ assigns: { count } }).start();
  for(const id of ['a', 'b', 'c']) {
    book.send({ type: 'add', data: id });
  }
  const [a, b, c] = book.context.cells;
  log.length = 0;
  book.send({ type: 'runAll', data: 42 });
  assert.deepEqual(log, ['run a', 'run b', 'run c', 'ran a', 'ran b', 'ran c']);
  assert.deepEqual([a.state, b.state, c.state], ['done', 'done', 'done']);
  assert.deepEqual([a.context.runs, b.context.runs, c.context.runs], [42, 42, 42], 'the data of the event being handled');
  assert.equal(book.context.lastRan, c);
  assert.equal(book.context.replies, 3);

  // The data: the event's, a key, a literal, a function's (once), self.
  book.send({ type: 'title', data: 'Mine' });
  assert.deepEqual([a, b, c].map(m => m.context.name), ['Mine', 'Mine', 'Mine']);
  book.context = { ...book.context, title: 'Notes' };
  book.send('rename');
  assert.deepEqual([a, b, c].map(m => m.context.name), ['Notes', 'Notes', 'Notes']);
  book.send('named');
  assert.deepEqual([a, b, c].map(m => m.context.name), ['Untitled', 'Untitled', 'Untitled']);
  book.send('stamped');
  assert.deepEqual([a, b, c].map(m => m.context.name), ['stamp 2', 'stamp 2', 'stamp 2']);
  assert.equal(util.stampCount(), 2);
  book.send('pokeAll');
  assert.deepEqual([a, b, c].map(m => m.context.by), [book, book, book]);

  // A send to the one machine in a key is unchanged.
  book.send({ type: 'focus', data: 'me' });
  assert.equal(book.context.focused.context.by, 'me');
  assert.equal(a.context.by, book, 'the list is not sent to');

  // A machine removed while the send goes out is still sent to, and one
  // appended meanwhile is not: here the parent's list is replaced from
  // inside the send, by a machine of the host's in it.
  const other = mod.createNotebook({ assigns: { count } }).start();
  other.send({ type: 'add', data: 'p' });
  other.send({ type: 'meddler', data: 'm' });
  other.send({ type: 'add', data: 'q' });
  const [p, , q] = other.context.cells;
  log.length = 0;
  other.send({ type: 'runAll', data: 1 });
  assert.deepEqual(log, ['run p', 'run m', 'run q', 'ran p', 'ran q']);
  assert.equal(p.state, 'done', 'taken out of the list during the send, but sent to');
  assert.deepEqual(other.context.cells.map(m => m.context.id), ['m', 'q', 'late'], 'the late one was not sent to');
  log.length = 0;
  other.send({ type: 'runAll', data: 2 });
  assert.deepEqual(log, ['run m', 'run q', 'late got it']);
  assert.equal(q.context.again, 2);

  // Replies that change the list are queued, so they wait for the send:
  // each machine has the parent remove it, and none after it is skipped.
  const third = mod.createNotebook({ assigns: { count } }).start();
  for(const id of ['x', 'y', 'z']) {
    third.send({ type: 'add', data: id });
  }
  const leaving = third.context.cells;
  const sent = [];
  for(const m of leaving) {
    m.subscribe(() => sent.push(m.context.id));
  }
  log.length = 0;
  third.send('leaveAll');
  assert.deepEqual(sent, ['x', 'y', 'z'], 'every machine was sent to');
  assert.deepEqual(log, ['gone x', 'gone y', 'gone z']);
  assert.deepEqual(third.context.cells, []);
}
