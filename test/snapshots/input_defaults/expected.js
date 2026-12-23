export function createTimer({ context = {} } = {}) {
  context = { label: 'Untitled', seconds: 60, running: false, ...context };
  const listeners = new Set();
  const states = {
    idle: {
      start() {
        machine.context = { ...machine.context, running: true };
        machine.state = 'idle';
      }
    }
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

export function createPage({ context = {} } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    ready: {
      add() {
        machine.context.timer?.stop();
        machine.context = {
          ...machine.context,
          timer: createTimer({
            context: {
              owner: machine
            }
          }).start()
        };
      },
      named(event) {
        machine.context.timer?.stop();
        machine.context = {
          ...machine.context,
          timer: createTimer({
            context: {
              label: event.data,
              owner: machine
            }
          }).start()
        };
      }
    }
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'ready',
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
      notify();
      return machine;
    },
    stop() {
      if(machine.context.timer) {
        machine.context.timer.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
