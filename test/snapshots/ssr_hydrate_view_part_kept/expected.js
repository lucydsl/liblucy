// A value as HTML text, or an attribute's value.
function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
}

export function createPanel({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<h3><!--[-->${escape(machine.context.title)}<!--]--></h3>`;
  }

  const listeners = new Set();
  const states = {
    shown: {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'shown',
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

export function createPage({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<!--[-->${machine.context.header?.render() ?? ''}<!--]--><main><!--[-->${machine.state === 'open' ? `<!--[-->${machine.context.body?.render() ?? ''}<!--]--><p>end</p>` : ''}<!--]--></main>`;
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    closed: {
      show(event) {
        machine.context.body?.stop();
        machine.context = {
          ...machine.context,
          body: createPanel({
            context: {
              title: event.data
            }
          }).start()
        };
      },
      open() {
        machine.state = 'open';
      }
    },
    open: {
      show(event) {
        machine.context.body?.stop();
        machine.context = {
          ...machine.context,
          body: createPanel({
            context: {
              title: event.data
            }
          }).start()
        };
      },
      close() {
        enterClosed();
      },
      hide() {
        machine.context.body?.stop();
        machine.context = { ...machine.context, body: null };
      }
    }
  };
  function enterClosed() {
    machine.state = 'closed';
    machine.context.header?.stop();
    machine.context = {
      ...machine.context,
      header: createPanel({
        context: {
          title: 'Top'
        }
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
    state: 'closed',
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
      run(enterClosed);
      return machine;
    },
    stop() {
      if(machine.context.header) {
        machine.context.header.stop();
      }
      if(machine.context.body) {
        machine.context.body.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
