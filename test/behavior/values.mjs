// Values Lucy names without computing them: literals, paths as deep as
// needed, ! on a key or a path in a guard, and the defaults of inputs.
export const source = `
use './util.js' { isAdmin }

machine timer {
  input label(string) = 'Untitled'
  input seconds = 60
  input running = false
  input owner

  initial state idle {
    start => guard(!running) => assign(running, true) => idle
    stop => guard(running) => idle
  }
}

machine session {
  guard admin = isAdmin

  initial state introducing {
    @entry => assign(state, '–') => assign(done, false) => assign(note, 'it\\'s "here"') => assign(count, 0)
    => idle
  }

  state idle {
    login => guard(event.data.ok) => assign(user, event.data.user) => assign(name, event.data.user.name) => active
    login => guard(!event.data.ok) => assign(error, event.data.reason) => idle
  }

  state active {
    rename => guard(!locked) => assign(name, event.data) => assign(copy, context.user.name) => active
    lock => guard(!context.locked) => assign(locked, true) => assign(ratio, -0.5) => assign(user, null) => active
    unlock => assign(locked, false) => active
    promote => admin => guard(!context.user.profile.verified) => assign(level, context.user.profile.level) => active
    timer => assign(timer, spawn(timer) {
      owner = self
    })
    namedTimer => assign(timer, spawn(timer) {
      label = 'Tea'
      seconds = 180
      owner = event.data.owner
    })
    tell => send(parent, told, 'hello') => send(parent, deep, context.user.name)
  }
}
`;

export const modules = {
  './util.js': `
export const isAdmin = (context) => context.user?.admin === true;
`
};

export default function run({ mod, assert }) {
  const got = [];
  const host = { send: event => got.push(event) };
  const session = mod.createSession({ parent: host }).start();

  // Literals, in an entry's run of assigns.
  assert.equal(session.state, 'idle');
  assert.deepEqual(session.context, { state: '–', done: false, note: 'it\'s "here"', count: 0 });

  // Paths of the event, as deep as needed, and ! on one in a guard. A path
  // that isn't there is undefined, not an error.
  session.send({ type: 'login', data: { ok: false, reason: 'nope' } });
  assert.equal(session.state, 'idle');
  assert.equal(session.context.error, 'nope');
  session.send({ type: 'login' });
  assert.equal(session.state, 'idle', '!event.data.ok with no data');
  assert.equal(session.context.error, undefined);
  const user = { name: 'Ada', admin: true, profile: { verified: false, level: 3 } };
  session.send({ type: 'login', data: { ok: true, user } });
  assert.equal(session.state, 'active');
  assert.equal(session.context.user, user);
  assert.equal(session.context.name, 'Ada');

  // ! on a key, and a path of the context.
  session.send({ type: 'rename', data: 'Bo' });
  assert.equal(session.context.name, 'Bo');
  assert.equal(session.context.copy, 'Ada');
  session.send('lock');
  assert.equal(session.context.locked, true);
  assert.equal(session.context.ratio, -0.5);
  assert.equal(session.context.user, null);
  session.send({ type: 'rename', data: 'Cy' });
  assert.equal(session.context.name, 'Bo', 'guard(!locked) stops it');
  session.send('lock');
  assert.equal(session.context.locked, true);

  // A named guard and a deep path in a row.
  session.send('unlock');
  session.send({ type: 'login', data: { ok: true, user } });
  session.send({ type: 'login', data: { ok: true, user } });
  assert.equal(session.state, 'active');
  session.context = { ...session.context, user };
  session.send('promote');
  assert.equal(session.context.level, 3);

  // Sends with a literal and with a path.
  session.send('tell');
  assert.deepEqual(got, [{ type: 'told', data: 'hello' }, { type: 'deep', data: 'Ada' }]);

  // Inputs with defaults: the ones a spawn leaves out take them.
  session.send('timer');
  const timer = session.context.timer;
  assert.deepEqual(timer.context, { label: 'Untitled', seconds: 60, running: false, owner: session });
  timer.send('start');
  assert.equal(timer.context.running, true);
  session.send({ type: 'namedTimer', data: { owner: 'me' } });
  assert.deepEqual(session.context.timer.context, { label: 'Tea', seconds: 180, running: false, owner: 'me' });
  assert.equal(timer.state, 'idle');

  // Created by the host: what it gives replaces the defaults.
  const alone = mod.createTimer({ context: { owner: 'host', seconds: 5 } }).start();
  assert.deepEqual(alone.context, { label: 'Untitled', seconds: 5, running: false, owner: 'host' });
  const bare = mod.createTimer().start();
  assert.deepEqual(bare.context, { label: 'Untitled', seconds: 60, running: false });
  const off = mod.createTimer({ context: { running: true } }).start();
  off.send('stop');
  assert.equal(off.state, 'idle');
}
