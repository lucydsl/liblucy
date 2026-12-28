import { runnerLink } from './link.js';

export function createRunner({ context = {} } = {}) {
  const listeners = new Set();
  const states = {
    on: {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'on',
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

export function createConsole({ context = {} } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    running: {
      exit() {
        exitRunning();
        machine.context.link?.stop();
        machine.context = { ...machine.context, link: null };
        machine.context.external?.stop();
        machine.context = { ...machine.context, external: null };
        machine.state = 'idle';
      }
    },
    idle: {
      again() {
        enterRunning();
      },
      halt() {
        machine.state = 'stop';
      }
    },
    stop: {}
  };
  function enterRunning() {
    machine.state = 'running';
    {
      const context = { ...machine.context };
      context.link?.stop();
      context.link = createRunner().start();
      context.external?.stop();
      context.external = runnerLink({ parent: machine }).start();
      machine.context = context;
    }
  }
  function exitRunning() {
    machine.context.link?.stop();
    machine.context = { ...machine.context, link: null };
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
    state: 'running',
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
      run(enterRunning);
      return machine;
    },
    stop() {
      if(machine.context.link) {
        machine.context.link.stop();
      }
      if(machine.context.external) {
        machine.context.external.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
