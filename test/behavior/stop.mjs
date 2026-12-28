// stop(key): the machine a key holds is stopped and the key set to null;
// a key that holds nothing is only set to null. A state can still be
// called stop and be a target, and an event can be called stop.
export const source = `
use './util.js' { makeLink }

machine runner {
  initial state on {
    ping => assign(pinged, true) => on
  }
}

machine console {
  action halt = stop(external)

  initial state running {
    @entry => assign(link, spawn(runner)) => assign(external, spawn(makeLink))
    exit => stop(link) => halt => idle
    stop => stop
  }

  state idle {
    again => running
    exit => stop(link) => idle
  }

  state stop {}
}
`;

export const modules = {
  './util.js': `
import { log } from './log.js';
export const makeLink = () => ({
  start() { log.push('link started'); return this; },
  stop() { log.push('link stopped'); },
  send() {}
});
`
};

export default function run({ mod, log, assert }) {
  const machine = mod.createConsole().start();
  const first = machine.context.link;
  assert.equal(first.state, 'on');
  let heard = 0;
  first.subscribe(() => heard++);
  assert.deepEqual(log.splice(0), ['link started']);

  // The machine is stopped, so no one hears from it, and the key is null,
  // so the view and send see nothing there.
  machine.send('exit');
  assert.equal(machine.state, 'idle');
  assert.equal(machine.context.link, null);
  assert.equal(machine.context.external, null);
  assert.deepEqual(log.splice(0), ['link stopped']);
  first.send('ping');
  assert.equal(heard, 0, 'a stopped machine has no listeners');

  // Stopping a key that holds nothing is fine.
  machine.send('exit');
  assert.equal(machine.context.link, null);
  assert.deepEqual(log.splice(0), []);

  // Spawning into the key again makes a new machine.
  machine.send('again');
  assert.notEqual(machine.context.link, first);
  assert.equal(machine.context.link.state, 'on');

  // stop on its own is the state called stop, and the event called stop.
  machine.send('stop');
  assert.equal(machine.state, 'stop');
}
