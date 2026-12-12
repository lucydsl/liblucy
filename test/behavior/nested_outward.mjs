// A transition in a nested machine can target a state outside it. Its
// target is looked for among its own siblings, then its parent's, and so on
// out to the top level, and the nearest wins. The transition leaves every
// state on the way out, inner first, with their exit actions, and enters
// the target with its entry actions. A target that is an ancestor of the
// transition's state is left and entered again.
export const source = `
use './util.js' { log, save }

initial state closed {
  @entry => action(log)
  open => editing
  timed => waiting
}

state editing {
  @entry => action(log)
  @exit => action(log)
  close => closed

  machine step {
    initial state confirming {
      @exit => action(log)
      confirm => closed
      restart => editing
      ahead => editing.saving
      again => confirming
    }

    state saving {
      @entry => action(log)
      @exit => action(log)
      invoke(save) {
        done => closed
      }
    }
  }
}

state waiting {
  delay(1s) => closed

  machine inner {
    initial state ready {
      leave => closed
    }
  }
}
`;

export const modules = {
  './util.js': `
import { log as entries } from './log.js';
export const log = (context, event) => { entries.push(event.type); };
export const save = () => Promise.resolve();
`
};

export default async function run({ mod, log, clock, assert }) {
  const machine = mod.default().start();
  log.splice(0);

  // An event of a nested state that targets a top-level state: the
  // nested state is left, then its parent, then the target is entered.
  machine.send('open');
  assert.equal(machine.state, 'editing.confirming');
  log.splice(0);
  machine.send('confirm');
  assert.equal(machine.state, 'closed');
  assert.deepEqual(log.splice(0), ['confirm', 'confirm', 'confirm'],
    "confirming's exit, editing's exit, closed's entry");

  // The same from an invoke's done, in a nested state.
  machine.send('open');
  machine.send('ahead');
  assert.equal(machine.state, 'editing.saving', 'a dotted target resolves outward too');
  log.splice(0);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(machine.state, 'closed');
  assert.deepEqual(log.splice(0), ['done', 'done', 'done'], "saving's exit, editing's exit, closed's entry");

  // A target that is the state's own ancestor: left and entered again.
  machine.send('open');
  log.splice(0);
  machine.send('restart');
  assert.equal(machine.state, 'editing.confirming');
  assert.deepEqual(log.splice(0), ['restart', 'restart', 'restart'], "confirming's exit, editing's exit, editing's entry");

  // A sibling is still a sibling: the nearest name wins.
  machine.send('again');
  assert.equal(machine.state, 'editing.confirming');
  assert.deepEqual(log.splice(0), ['again'], "only confirming's exit");

  // A state left from inside clears its own timer.
  machine.send('close');
  machine.send('timed');
  assert.equal(machine.state, 'waiting.ready');
  assert.equal(clock.pending, 1);
  machine.send('leave');
  assert.equal(machine.state, 'closed');
  assert.equal(clock.pending, 0, "waiting's timer was cleared");

  // Machines without such a transition are as they were.
  const text = mod.default.toString();
  assert.ok(text.includes('exitEditing('));
}
