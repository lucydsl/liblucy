// A value as HTML text, or an attribute's value.
function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
}

export function createItem({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<li><!--[-->${escape(machine.context.text)}<!--]--></li>`;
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
    return `<main><!--[-->${machine.state === 'open' ? `<ul><!--[-->${(machine.context.items ?? []).map(actor => actor.render()).join('')}<!--]--></ul>` : ''}${machine.state === 'flat' ? `<!--[-->${(machine.context.logs ?? []).map(actor => actor.render()).join('')}<!--]--><p>end</p>` : ''}<!--]--></main>`;
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    open: {
      add(event) {
        machine.context = {
          ...machine.context,
          items: [
            ...(machine.context.items ?? []),
            createItem({
              context: {
                text: event.data
              }
            }).start()
          ]
        };
      },
      close() {
        machine.state = 'closed';
      }
    },
    closed: {
      add(event) {
        machine.context = {
          ...machine.context,
          items: [
            ...(machine.context.items ?? []),
            createItem({
              context: {
                text: event.data
              }
            }).start()
          ]
        };
      },
      open() {
        enterOpen();
      },
      flat() {
        machine.state = 'flat';
      },
      log(event) {
        machine.context = {
          ...machine.context,
          logs: [
            ...(machine.context.logs ?? []),
            createItem({
              context: {
                text: event.data
              }
            }).start()
          ]
        };
      }
    },
    flat: {
      add(event) {
        machine.context = {
          ...machine.context,
          logs: [
            ...(machine.context.logs ?? []),
            createItem({
              context: {
                text: event.data
              }
            }).start()
          ]
        };
      },
      wipe() {
        for(const actor of machine.context.logs ?? []) {
          actor.stop();
        }
        machine.context = { ...machine.context, logs: [] };
      },
      back() {
        machine.state = 'closed';
      }
    }
  };
  function enterOpen() {
    machine.state = 'open';
    machine.context = {
      ...machine.context,
      items: [
        ...(machine.context.items ?? []),
        createItem({
          context: {
            text: 'a'
          }
        }).start()
      ]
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
    state: 'open',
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
      run(enterOpen);
      return machine;
    },
    stop() {
      for(const actor of machine.context.items ?? []) {
        actor.stop();
      }
      for(const actor of machine.context.logs ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
