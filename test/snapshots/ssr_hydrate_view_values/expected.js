// A value as HTML text, or an attribute's value.
function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
}

// An attribute bound to a key: there for true and other values, as
// written, and left out for false, null and undefined.
function attr(name, value) {
  if(value == null || value === false) {
    return '';
  }
  return value === true ? ' ' + name : ' ' + name + '="' + escape(value) + '"';
}

export function createItem({ context = {} } = {}) {
  context = { title: 'Untitled', ...context };
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<li class="item" data-kind="todo"><!--[-->${escape(machine.context.title)}<!--]--></li>`;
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

export function createTimer({ context = {} } = {}) {
  context = { label: 'Timer', ...context };
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<h1 title="Say &quot;hi&quot; &amp; go" data-size="3" open><!--[-->${escape(machine.context.label)}<!--]--> &lt;3</h1><p${attr('hidden', !machine.context.running)}>Running: <!--[-->${escape(machine.context.running)}<!--]--> for <!--[-->${escape(machine.context.user?.name)}<!--]-->, <!--[-->${escape(machine.context.items?.length)}<!--]--> items</p><button type="button"${attr('disabled', machine.context.running)}>Start</button><button type="button"${attr('disabled', !machine.context.running)}>Stop</button><input type="checkbox"${attr('checked', !machine.context.running)}${attr('value', machine.context.user?.name ?? '')}><!--[-->${machine.state === 'running' ? `<p class="status"${attr('hidden', !machine.context.user?.active)}><!--[-->${escape(machine.context.user?.name)}<!--]--> is timing</p>` : ''}<!--]--><ul><!--[-->${(machine.context.items ?? []).map(actor => actor.render()).join('')}<!--]--></ul>42`;
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    idle: {
      start(event) {
        machine.context = { ...machine.context, running: true, user: event.data };
        machine.state = 'running';
      }
    },
    running: {
      stop() {
        machine.context = { ...machine.context, running: false };
        machine.state = 'idle';
      },
      add() {
        machine.context = {
          ...machine.context,
          items: [
            ...(machine.context.items ?? []),
            createItem().start()
          ]
        };
      },
      drop(event) {
        if(machine.context.items?.includes(event.data)) {
          event.data.stop();
          machine.context = { ...machine.context, items: machine.context.items.filter(actor => actor !== event.data) };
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
      for(const actor of machine.context.items ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
