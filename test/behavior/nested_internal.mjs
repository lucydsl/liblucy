// A transition to a state inside the one that handles it (`live.b` from
// `live`) is internal, as in SCXML's type="internal" and XState: the
// handling state isn't left, so its exit and entry actions don't run and
// its timers and invoke carry on. Only the state active inside it is left,
// and the target entered. The same goes for a target written through an
// ancestor (`live.b` from `live.a`): only what's inside the nearest state
// holding both is left. A transition to the state itself, or to one of
// its ancestors, still leaves it and enters it again (home#21).
export const source = `
use './util.js' { log, save }

initial state live {
  @entry => action(log)
  @exit => action(log)
  go => live.b
  deep => live.b.two
  reset => live
  delay(5s) => done

  machine inner {
    initial state a {
      @exit => action(log)
      through => live.b
    }

    state b {
      @entry => action(log)
      @exit => action(log)
      inward => b.two
      first => live.b.one

      machine leaf {
        initial state one {
          @exit => action(log)
        }
        state two {
          @entry => action(log)
          invoke(save) {
            done => live.a
          }
        }
      }
    }
  }
}

state done {}
`;

export const modules = {
  './util.js': `
import { log as entries } from './log.js';
export const log = (context, event) => { entries.push(event.type); };
let resolve;
export const save = () => new Promise(r => { resolve = r; });
export const finish = () => resolve();
`
};

export default async function run({ mod, helpers, log, clock, assert }) {
  const machine = mod.default().start();
  assert.equal(machine.state, 'live.a');
  assert.deepEqual(log.splice(0), ['start']);

  // live handles go, and its target is inside it: only a is left.
  machine.send('go');
  assert.equal(machine.state, 'live.b.one');
  assert.deepEqual(log.splice(0), ['go', 'go'], "a's exit, b's entry; not live's exit or entry");

  // A deeper target, from the state active at the time.
  machine.send('deep');
  assert.equal(machine.state, 'live.b.two');
  assert.deepEqual(log.splice(0), ['deep', 'deep', 'deep', 'deep'], "one's exit, b's exit, b's entry, two's entry");

  // From a nested state, to a state inside it, written from its level.
  machine.send('first');
  assert.equal(machine.state, 'live.b.one');
  assert.deepEqual(log.splice(0), [], "two has no exit, and b stays: nothing logged");
  machine.send('inward');
  assert.equal(machine.state, 'live.b.two');
  assert.deepEqual(log.splice(0), ['inward', 'inward'], "one's exit, two's entry; b stays");

  // An invoke's done, to a state inside an ancestor that holds both.
  helpers['./util.js'].finish();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(machine.state, 'live.a');
  assert.deepEqual(log.splice(0), ['done'], "b's exit only; live stays");

  // Written through an ancestor from a sibling: live, holding both, stays.
  machine.send('through');
  assert.equal(machine.state, 'live.b.one');
  assert.deepEqual(log.splice(0), ['through', 'through'], "a's exit, b's entry");

  // live was never left, so its timer, set when it was entered, still runs.
  assert.equal(clock.pending, 1);

  // A transition to the state itself leaves it and enters it again.
  clock.tick(4000);
  machine.send('reset');
  assert.equal(machine.state, 'live.a');
  assert.deepEqual(log.splice(0), ['reset', 'reset', 'reset', 'reset'], "one's exit, b's exit, live's exit, live's entry");
  clock.tick(4000);
  assert.equal(machine.state, 'live.a', "live's timer started again when it was entered again");
  clock.tick(1000);
  assert.equal(machine.state, 'done');
}
