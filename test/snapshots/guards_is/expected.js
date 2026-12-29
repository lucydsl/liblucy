export function createLight({ context = {} } = {}) {
  const listeners = new Set();
  const states = {
    red: {
      next() {
        machine.state = 'green';
      }
    },
    green: {
      next() {
        machine.state = 'red';
      }
    }
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'red',
    context,
    send(event) {
      if(typeof event === 'string') {
        event = { type: event };
      }
      const handler = states[machine.state][event.type];
      if(handler) {
        handler(event);
        notify();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      notify();
      return machine;
    },
    stop() {
      listeners.clear();
    }
  };
  return machine;
}

export function createJunction({ context = {}, services } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    setup: {},
    idle: {
      cross() {
        if(machine.context.main?.state === 'green') {
          machine.state = 'crossing';
        } else if(!(machine.context.side?.state === 'walk' || !!machine.context.side?.state?.startsWith('walk.')) && machine.context.ready) {
          machine.state = 'waiting';
        }
      },
      check() {
        if(machine.state === 'idle' && !(machine.state === 'live' || machine.state.startsWith('live.')) && machine.state === 'live.a') {
          machine.state = 'live.a';
        }
      }
    },
    crossing: {},
    waiting: {},
    'live.a': {},
    'live.b': {}
  };
  function enterSetup() {
    machine.state = 'setup';
    {
      const context = { ...machine.context };
      context.main?.stop();
      context.main = createLight().start();
      context.side?.stop();
      context.side = services.makeSide({ parent: machine }).start();
      machine.context = context;
    }
    machine.state = 'idle';
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  function run(step) {
    busy = true;
    try {
      step();
      notify();
      busy = false;
      if(queue.length) {
        machine.send(queue.shift());
      }
    } finally {
      queue.length = 0;
      busy = false;
    }
  }
  const machine = {
    state: 'setup',
    context,
    send(event) {
      if(typeof event === 'string') {
        event = { type: event };
      }
      if(busy) {
        queue.push(event);
        return;
      }
      busy = true;
      try {
        do {
          const handler = states[machine.state][event.type];
          if(handler) {
            handler(event);
            notify();
          }
        } while((event = queue.shift()));
      } finally {
        queue.length = 0;
        busy = false;
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      run(enterSetup);
      return machine;
    },
    stop() {
      if(machine.context.main) {
        machine.context.main.stop();
      }
      if(machine.context.side) {
        machine.context.side.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
