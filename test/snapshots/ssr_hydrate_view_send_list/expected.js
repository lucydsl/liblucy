// A value as HTML text, or an attribute's value.
function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
}

export function createCell({ context = {} } = {}) {
  context = { status: 'idle', ...context };
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<li class="cell"><code><!--[-->${escape(machine.context.source)}<!--]--></code> <span class="status"><!--[-->${escape(machine.context.status)}<!--]--></span></li>`;
  }

  const listeners = new Set();
  const states = {
    idle: {
      run() {
        machine.context = { ...machine.context, status: 'running' };
        machine.state = 'running';
      }
    },
    running: {
      clear() {
        machine.context = { ...machine.context, status: 'idle' };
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
    render,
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

export function createNotebook({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<button>Run all</button><button>Clear</button><ol><!--[-->${(machine.context.cells ?? []).map(actor => actor.render()).join('')}<!--]--></ol>`;
  }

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
                source: event.data
              }
            }).start()
          ]
        };
      },
      runAll(event) {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'run', data: event.data });
        }
      },
      clearAll(event) {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'clear', data: event.data });
        }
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
    render,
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
      for(const actor of machine.context.cells ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
