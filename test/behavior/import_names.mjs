// An import with a name the output uses for itself is renamed in the
// output (`import { enterClosed as enterClosed2 }`), and called by its
// alias, so it is never shadowed by, and never shadows, the output's own:
// a state's enter, exit and always functions, an event handler of a
// compound state, a timer, a factory, and the fixed names (notify,
// listeners, states, machine).
export const source = `
use './util.js' { enterClosed, exitEditing, alwaysChecking, editingOnClose, waitingTimer, createDialog, notify, listeners, states, machine, enterClosed2 }

machine dialog {
  initial state closed {
    @entry => action(enterClosed) => action(enterClosed2)
    open => editing
    wait => waiting
    check => checking
  }

  state editing {
    @exit => action(exitEditing) => action(notify) => action(listeners)
    close => action(editingOnClose) => closed

    machine step {
      initial state confirming {
        confirm => action(states) => closed
      }
    }
  }

  state waiting {
    delay(1s) => action(waitingTimer) => closed
  }

  state checking {
    => action(alwaysChecking) => action(machine) => closed
  }
}
`;

export const modules = {
  './util.js': `
import { log } from './log.js';
const named = name => () => { log.push(name); };
export const enterClosed = named('enterClosed');
export const enterClosed2 = named('enterClosed2');
export const exitEditing = named('exitEditing');
export const alwaysChecking = named('alwaysChecking');
export const editingOnClose = named('editingOnClose');
export const waitingTimer = named('waitingTimer');
export const createDialog = named('createDialog');
export const notify = named('notify');
export const listeners = named('listeners');
export const states = named('states');
export const machine = named('machine');
`
};

export default function run({ mod, log, clock, assert }) {
  const dialog = mod.createDialog().start();
  assert.deepEqual(log.splice(0), ['enterClosed', 'enterClosed2'], 'both imports, the second not mistaken for the first');

  dialog.send('open');
  dialog.send('close');
  assert.deepEqual(log.splice(0), ['exitEditing', 'notify', 'listeners', 'editingOnClose', 'enterClosed', 'enterClosed2']);

  dialog.send('open');
  dialog.send('confirm');
  assert.deepEqual(log.splice(0), ['exitEditing', 'notify', 'listeners', 'states', 'enterClosed', 'enterClosed2']);

  dialog.send('wait');
  clock.tick(1000);
  assert.deepEqual(log.splice(0), ['waitingTimer', 'enterClosed', 'enterClosed2']);

  dialog.send('check');
  assert.deepEqual(log.splice(0), ['alwaysChecking', 'machine', 'enterClosed', 'enterClosed2']);
  assert.equal(dialog.state, 'closed');

  // The output keeps its own names.
  const text = mod.createDialog.toString();
  assert.ok(text.includes('function enterClosed(') && text.includes('enterClosed3(machine.context, event)'),
    'enterClosed2 is an import too, so the alias of enterClosed skips it');
  assert.ok(text.includes('const listeners = new Set'));
}
