// A value as HTML text, or an attribute's value.
function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
}

export function createRunner({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<p class="runner"><!--[-->${escape(machine.context.label)}<!--]--> <button>Finish</button></p>`;
  }

  const listeners = new Set();
  const states = {
    running: {
      finish() {
        machine.state = 'finished';
      }
    },
    finished: {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'running',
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

export function createConsole({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<section><h2>Console</h2><!--[-->${machine.context.link?.render() ?? ''}<!--]--><footer>end</footer></section>`;
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    idle: {
      run(event) {
        machine.context.link?.stop();
        machine.context = {
          ...machine.context,
          link: createRunner({
            context: {
              label: event.data
            }
          }).start()
        };
        machine.state = 'running';
      }
    },
    running: {
      run(event) {
        machine.context.link?.stop();
        machine.context = {
          ...machine.context,
          link: createRunner({
            context: {
              label: event.data
            }
          }).start()
        };
      },
      exit() {
        machine.context.link?.stop();
        machine.context = { ...machine.context, link: null };
        machine.state = 'idle';
      },
      forget() {
        machine.context = { ...machine.context, link: null };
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
      if(machine.context.link) {
        machine.context.link.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
