// A value as HTML text, or an attribute's value.
function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
}

// An attribute bound to a key: there for true and other values, as
// written, and left out for false, null and undefined. aria- and data-
// attributes are strings, so true and false are written as words.
function attr(name, value) {
  if(typeof value === 'boolean' && /^(aria|data)-/.test(name)) {
    value = String(value);
  }
  if(value == null || value === false) {
    return '';
  }
  return value === true ? ' ' + name : ' ' + name + '="' + escape(value) + '"';
}

export function createTabs({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<button${attr('aria-selected', machine.state === 'lucy')}>Lucy</button><button${attr('aria-selected', machine.state === 'js')}${attr('data-more', (machine.state === 'more' || machine.state.startsWith('more.')))}>JS</button>`;
  }

  const listeners = new Set();
  const states = {
    lucy: {
      pick() {
        machine.state = 'js';
      }
    },
    js: {
      pick() {
        machine.state = 'lucy';
      }
    },
    'more.a': {},
    'more.b': {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'lucy',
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
    return `<!--[-->${machine.context.tabs?.render() ?? ''}<!--]--><pre${attr('hidden', machine.context.tabs?.state !== 'lucy')} data-open="true" data-shut="false">lucy</pre><span><!--[-->${machine.state !== 'idle'}<!--]--></span><div><!--[-->${machine.state === 'busy' ? `<p${attr('hidden', machine.state !== 'busy')}${attr('data-tab', (machine.context.tabs?.state === 'more' || !!machine.context.tabs?.state?.startsWith('more.')))}><!--[-->${machine.context.tabs?.state === 'more.b'}<!--]--></p>` : ''}<!--]--></div>`;
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    idle: {
      go() {
        if(machine.context.tabs?.state === 'js') {
          machine.state = 'busy';
        }
      },
      drop() {
        machine.context.tabs?.stop();
        machine.context = { ...machine.context, tabs: null };
      }
    },
    busy: {
      back() {
        enterIdle();
      }
    }
  };
  function enterIdle() {
    machine.state = 'idle';
    machine.context.tabs?.stop();
    machine.context = { ...machine.context, tabs: createTabs().start() };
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
      run(enterIdle);
      return machine;
    },
    stop() {
      if(machine.context.tabs) {
        machine.context.tabs.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
