// is(state) and is(key, state) in guards, with and without !: the machine's
// own state, a nested one (is of a parent state is true in any of its
// children), and the state of a machine kept in a key, which a key holding
// nothing makes false. A machine from elsewhere (here a :symbol's) isn't
// checked when compiled; its state is read as it is.
export const source = `
machine light {
  initial state red {
    next => green
  }
  state green {
    next => red
  }
}

machine junction {
  initial state setup {
    => assign(main, spawn(light)) => assign(side, spawn(:makeSide)) => idle
  }
  state idle {
    cross => guard(is(main, green)) => crossing
    cross => guard(!is(side, walk)) => waiting
    cross => guard(is(side, walk.flashing)) => hurrying
    cross => blocked
    empty => stop(main)
  }
  state crossing {
    check => guard(is(crossing)) => guard(!is(idle)) => checked
  }
  state checked {}
  state waiting {
    back => idle
  }
  state hurrying {
    back => idle
  }
  state blocked {
    back => idle
  }
  state live {
    machine inner {
      initial state a {
        test => guard(is(live)) => guard(is(live.a)) => guard(!is(live.b)) => b
      }
      state b {}
    }
  }
  state other {
    enter => live
  }
}
`;

export default function run({ mod, assert }) {
  // A machine from elsewhere: only its state is read.
  const side = { state: 'stop', start() { return side; }, stop() {}, subscribe() { return () => {}; }, send() {} };
  const junction = mod.createJunction({ services: { makeSide: () => side } }).start();
  assert.equal(junction.state, 'idle');

  // main is red and side isn't walking.
  junction.send('cross');
  assert.equal(junction.state, 'waiting');
  junction.send('back');

  // side is walking, but not flashing.
  side.state = 'walk.steady';
  junction.send('cross');
  assert.equal(junction.state, 'blocked');
  junction.send('back');

  // walk.flashing is in walk.
  side.state = 'walk.flashing';
  junction.send('cross');
  assert.equal(junction.state, 'hurrying');
  junction.send('back');

  // A kept machine of this file.
  junction.context.main.send('next');
  junction.send('cross');
  assert.equal(junction.state, 'crossing');

  // The machine's own state.
  junction.send('check');
  assert.equal(junction.state, 'checked');

  // A key holding nothing: is is false, and !is true.
  const other = mod.createJunction({ services: { makeSide: () => side } }).start();
  other.send('empty');
  assert.equal(other.context.main, null);
  side.state = 'stop';
  other.send('cross');
  assert.equal(other.state, 'waiting');

  // Nested states.
  const nested = mod.createJunction({ services: { makeSide: () => side } });
  nested.state = 'other';
  nested.send('enter');
  assert.equal(nested.state, 'live.a');
  nested.send('test');
  assert.equal(nested.state, 'live.b');
}
