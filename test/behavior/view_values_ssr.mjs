// A view's literals are constant markup, its paths read through a key,
// and ! negates a key or a path: on a server, boolean attributes are
// written for true and left out for false, whichever way they come.
export const target = 'ssr';

export const source = `
machine item {
  input title = 'Untitled'

  initial state shown {}

  view {
    <li data-kind={'todo'}>{title}</li>
  }
}

machine timer {
  input label(string) = 'Timer'

  initial state idle {
    start => assign(running, true) => assign(user, event.data) => running
  }

  state running {
    stop => assign(running, false) => idle
    add => append(items, spawn(item))
  }

  view {
    <h1 title={'Say "hi" & go'} data-size={3} hidden={false} open={true}>{label}{' '}{'<3'}</h1>
    <p hidden={!running}>{!running} {user.name} {items.length}</p>
    <button disabled={running}>Start</button><button disabled={!running}>Stop</button>
    <input type="checkbox" checked={!running} value={user.name}>
    <ul>{items}</ul>{null}{42}
  }
}
`;

export default function run({ mod, assert }) {
  const timer = mod.createTimer().start();
  // The literals are in the markup as it is, escaped by the compiler.
  const head = '<h1 title="Say &quot;hi&quot; &amp; go" data-size="3" open>Timer &lt;3</h1>';
  // Before anything is assigned: running is undefined, so !running is
  // true, and a path through a key that isn't there is empty.
  assert.equal(timer.render(),
    head +
    '<p hidden>true  </p><button>Start</button><button disabled>Stop</button>' +
    '<input type="checkbox" checked value=""><ul></ul>42');

  timer.send({ type: 'start', data: { name: 'Ada' } });
  timer.send('add');
  timer.send('add');
  assert.equal(timer.render(),
    head +
    '<p>false Ada 2</p><button disabled>Start</button><button>Stop</button>' +
    '<input type="checkbox" value="Ada">' +
    '<ul><li data-kind="todo">Untitled</li><li data-kind="todo">Untitled</li></ul>42');

  // An input's default is what the view shows when it isn't given.
  const named = mod.createTimer({ context: { label: 'Tea' } }).start();
  assert.ok(named.render().includes('open>Tea &lt;3</h1>'));
}
