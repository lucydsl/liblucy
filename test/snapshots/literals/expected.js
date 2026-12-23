export function createCounter({ context = {} } = {}) {
  const listeners = new Set();
  const states = {
    idle: {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'idle',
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

export function createSession({ assigns, context = {}, parent } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    introducing: {},
    ready: {
      one() {
        machine.context = { ...machine.context, count: 1 };
      },
      half() {
        machine.context = { ...machine.context, ratio: 0.5, offset: -2, debt: -0.25 };
      },
      clear() {
        machine.context = { ...machine.context, user: null, note: 'it\'s "quoted"' };
      },
      yes(event) {
        {
          const context = { ...machine.context };
          context.done = true;
          context.total = assigns.sum(context, event);
          machine.context = context;
        }
      },
      make() {
        machine.context.counter?.stop();
        machine.context = {
          ...machine.context,
          counter: createCounter({
            context: {
              label: 'Clicks',
              step: 2
            }
          }).start()
        };
      },
      tell() {
        parent?.send({ type: 'told', data: 'hello' });
      },
      flag() {
        parent?.send({ type: 'flagged', data: true });
      },
      restart() {
        enterIntroducing();
      }
    }
  };
  function enterIntroducing() {
    machine.state = 'introducing';
    machine.context = { ...machine.context, state: '–', done: false, context: "{}", count: 0 };
    machine.state = 'ready';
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
    state: 'introducing',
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
      run(enterIntroducing);
      return machine;
    },
    stop() {
      if(machine.context.counter) {
        machine.context.counter.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
