import { focusEditor, scrollLog } from './host.js';

// A value as HTML text, or an attribute's value.
function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
}

export function createLine({ actions, context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<li><!--[-->${escape(machine.context.text)}<!--]--></li>`;
  }

  const refs = { row: null };

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    shown: {
      pick(event) {
        actions.select(machine.context, event, refs);
      }
    }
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

export function createConsole({ actions, assigns, context = {}, delays, guards, services } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<textarea>\n${escape(machine.context.text)}</textarea><ul><!--[-->${(machine.context.lines ?? []).map(actor => actor.render()).join('')}<!--]--></ul><svg><g></g></svg><button>reset</button><!--[-->${machine.state === 'waiting' ? `<p class="status">Loaded</p>` : ''}<!--]-->`;
  }

  const refs = { editor: null, list: null, diagram: null, nodes: null, status: null };

  const listeners = new Set();
  let busy = false;
  const queue = [];
  let loadingPromise;
  let waitingTimer;
  const states = {
    ready: {
      reset(event) {
        focusEditor(machine.context, event, refs);
        machine.state = 'ready';
      },
      submit(event) {
        if(guards.hasText(machine.context, event, refs)) {
          {
            const context = { ...machine.context };
            context.text = assigns.readText(context, event, refs);
            context.lines = [
              ...(context.lines ?? []),
              createLine({
                context: {
                  text: context.text
                },
                actions: {
                  select: actions.selectLine
                }
              }).start()
            ];
            machine.context = context;
          }
          machine.state = 'ready';
        }
      },
      load(event) {
        enterLoading(event);
      }
    },
    loading: {},
    waiting: {}
  };
  function enterLoading(event) {
    machine.state = 'loading';
    const promise = services.load(machine.context, event, refs);
    loadingPromise = promise;
    promise.then(data => {
      if(loadingPromise !== promise) return;
      const event = { type: 'done', data };
      run(() => {
        machine.context = { ...machine.context, log: event.data };
        enterWaiting(event);
      });
    });
  }
  function enterWaiting(event) {
    machine.state = 'waiting';
    waitingTimer = setTimeout(() => {
      const event = { type: 'delay' };
      run(() => {
        scrollLog(machine.context, event, refs);
        machine.state = 'ready';
      });
    }, delays.pause(machine.context, event, refs));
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
      loadingPromise = undefined;
      clearTimeout(waitingTimer);
      for(const actor of machine.context.lines ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
