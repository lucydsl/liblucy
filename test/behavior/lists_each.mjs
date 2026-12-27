// Emptying, trimming and filling a list of machines. clear(key) stops
// every machine in the list and leaves it empty; trim(key, n) keeps the
// newest n and stops the rest; append(key, each(source, spawn(x))) makes
// and starts a machine for each element of an array, in order, with item
// the element in the spawn's block. A source that isn't there is an empty
// array. Replacing a list is clear, then append.
export const source = `
use './util.js' { linesOf }

machine line {
  input text
  input kind = 'plain'
  input screen

  initial state shown {
    delay(1s) => shown
  }
}

machine screen {
  action wipe = clear(lines)

  initial state ready {
    @entry => append(lines, each(context.opening, spawn(line) {
      text = item
      screen = self
    }))
    print => append(lines, each(event.data, spawn(line) {
      text = item.text
      kind = item.style.kind
      screen = self
    })) => trim(lines, 3)
    load => clear(lines) => append(lines, each(linesOf, spawn(line) {
      text = item
      screen = context.owner
    })) => assign(loaded, true)
    reset => wipe
  }
}

machine history {
  initial state ready {
    fill => append(entries, each(:entriesOf, spawn(line) {
      text = item.text
      screen = parent
    }))
    empty => clear(entries)
  }
}
`;

export const modules = {
  './util.js': `
export const linesOf = (context, event) => event.data.split(' ');
`
};

const texts = machine => (machine.context.lines ?? []).map(line => line.context.text);

export default function run({ mod, clock, assert }) {
  // An array in the context, as the machine starts.
  const screen = mod.createScreen({ context: { opening: ['hello', 'there'], owner: 'host' } }).start();
  assert.deepEqual(texts(screen), ['hello', 'there']);
  const [hello] = screen.context.lines;
  assert.equal(hello.state, 'shown', 'each was started');
  assert.equal(hello.context.screen, screen, 'self is the spawning machine');
  assert.equal(hello.context.kind, 'plain', 'an input left out has its default');
  assert.equal(clock.pending, 2, 'each has its timer');

  // Paths from the element, and more appended to the end.
  const seen = [];
  screen.subscribe(m => seen.push(texts(m).join(',')));
  screen.send({ type: 'print', data: [{ text: 'a', style: { kind: 'error' } }, { text: 'b' }] });
  assert.deepEqual(seen.splice(0), ['there,a,b'], 'trimmed to the newest 3 before the notification');
  assert.equal(hello.state, 'shown');
  assert.equal(clock.pending, 3, 'the trimmed one was stopped');
  const [, a, b] = screen.context.lines;
  assert.equal(a.context.kind, 'error');
  assert.equal(b.context.kind, undefined, 'a name that is not there is undefined');

  // Fewer than the count: nothing is trimmed, and the list is the same.
  const before = screen.context.lines;
  screen.send({ type: 'print', data: [] });
  assert.equal(screen.context.lines.length, 3);
  assert.deepEqual(screen.context.lines, before);

  // A source that isn't there adds nothing.
  screen.send({ type: 'print' });
  assert.deepEqual(texts(screen), ['there', 'a', 'b']);

  // Replacing: clear stops every one, then each makes the new ones, from
  // a function called with the context and the event.
  screen.send({ type: 'load', data: 'x y z w' });
  assert.deepEqual(texts(screen), ['x', 'y', 'z', 'w'], 'each adds them all; trim is only on print');
  assert.equal(screen.context.lines[0].context.screen, 'host', 'a path of the context');
  assert.equal(screen.context.loaded, true);
  assert.equal(clock.pending, 4, 'the old ones were stopped');
  assert.equal(a.state, 'shown');

  // clear from a named action; the list is empty, not gone.
  screen.send('reset');
  assert.deepEqual(screen.context.lines, []);
  assert.equal(clock.pending, 0);
  screen.send('reset');
  assert.deepEqual(screen.context.lines, []);

  // Running again adds again.
  screen.send({ type: 'load', data: 'p' });
  screen.send({ type: 'load', data: 'q r' });
  assert.deepEqual(texts(screen), ['q', 'r']);

  // stop() stops what each made.
  screen.stop();
  assert.equal(clock.pending, 0);

  // A :symbol as the source, from assigns; clear before any append.
  const parent = { send() {} };
  const history = mod.createHistory({ assigns: { entriesOf: (context, event) => event.data }, parent }).start();
  history.send('empty');
  assert.deepEqual(history.context.entries, []);
  history.send({ type: 'fill', data: [{ text: 'one' }, { text: 'two' }] });
  assert.deepEqual(history.context.entries.map(e => e.context.text), ['one', 'two']);
  assert.equal(history.context.entries[0].context.screen, parent, 'parent is the parent of the spawning machine');
  history.stop();
  assert.equal(clock.pending, 0);
}
