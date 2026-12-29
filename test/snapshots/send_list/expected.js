import { describe } from './host.js';

export function createCell({ context = {}, parent } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    idle: {
      run() {
        parent?.send({ type: 'ran', data: machine });
        machine.state = 'done';
      },
      reset() {
        machine.state = 'idle';
      },
      label(event) {
        machine.context = { ...machine.context, name: event.data };
      },
      poke(event) {
        machine.context = { ...machine.context, by: event.data };
      }
    },
    done: {
      reset() {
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
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}

export function createNotebook({ assigns, context = {} } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    ready: {
      add(event) {
        machine.context = {
          ...machine.context,
          cells: [
            ...(machine.context.cells ?? []),
            createCell({
              context: {
                id: event.data,
                notebook: machine
              },
              parent: machine
            }).start()
          ]
        };
      },
      runAll(event) {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'run', data: event.data });
        }
      },
      reset(event) {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'reset', data: event.data });
        }
      },
      title(event) {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'label', data: event.data });
        }
      },
      rename() {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'label', data: machine.context.title });
        }
      },
      named() {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'label', data: 'Untitled' });
        }
      },
      described(event) {
        {
          const data = describe(machine.context, event);
          for(const actor of machine.context.cells ?? []) {
            actor.send({ type: 'label', data });
          }
        }
      },
      symbol(event) {
        {
          const data = assigns.summarise(machine.context, event);
          for(const actor of machine.context.cells ?? []) {
            actor.send({ type: 'label', data });
          }
        }
      },
      pokeAll() {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'poke', data: machine });
        }
      },
      focus(event) {
        machine.context.focused.send({ type: 'poke', data: event.data });
      },
      ran(event) {
        if(machine.context.cells?.includes(event.data)) {
          event.data.stop();
          machine.context = { ...machine.context, cells: machine.context.cells.filter(actor => actor !== event.data) };
        }
      }
    }
  };
  function enterReady() {
    machine.state = 'ready';
    machine.context.focused?.stop();
    machine.context = {
      ...machine.context,
      focused: createCell({
        context: {
          id: 'focus',
          notebook: machine
        },
        parent: machine
      }).start()
    };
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
      run(enterReady);
      return machine;
    },
    stop() {
      if(machine.context.focused) {
        machine.context.focused.stop();
      }
      for(const actor of machine.context.cells ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
