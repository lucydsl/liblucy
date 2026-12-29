import { focusEditor, scrollLog } from './host.js';

// Markup, parsed once into a fragment for the machines to clone.
function template(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

let lineView;

export function createLine({ actions, context = {} } = {}) {
  lineView ??= template('<li><!></li>');
  const dom = lineView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const li = dom.firstChild;
  const textMarker = li.firstChild;
  li.addEventListener('click', data => machine.send({ type: 'pick', data }));
  textMarker.replaceWith(context.text ?? '');
  const refs = { row: li };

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
    dom,
    nodes,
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

let consoleView;
let consoleWaitingStatusView;

export function createConsole({ actions, assigns, context = {}, delays, guards, services } = {}) {
  consoleView ??= template('<textarea></textarea><ul><!></ul><svg><g></g></svg><button>reset</button><!>');
  const dom = consoleView.cloneNode(true);
  const textarea = dom.firstChild;
  const ul = textarea.nextSibling;
  const svg = ul.nextSibling;
  const button = svg.nextSibling;
  const statusSlot = button.nextSibling;
  const linesEnd = ul.firstChild;
  const g = svg.firstChild;
  textarea.value = context.text ?? '';
  for(const actor of context.lines ?? []) {
    linesEnd.before(...actor.nodes);
  }
  button.addEventListener('click', data => machine.send({ type: 'reset', data }));
  const first = dom.firstChild;
  const last = dom.lastChild;
  let p;
  let waitingStatus;
  function makeWaitingStatus() {
    consoleWaitingStatusView ??= template('<p class="status">Loaded</p>');
    const part = consoleWaitingStatusView.cloneNode(true);
    p = part.firstChild;
    return [...part.childNodes];
  }
  const refs = { editor: textarea, list: ul, diagram: svg, nodes: g, status: null };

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
          textarea.value = machine.context.text ?? '';
          linesEnd.before(...machine.context.lines.at(-1).nodes);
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
    waitingStatus ??= makeWaitingStatus();
    statusSlot.before(...waitingStatus);
    refs.status = p;
    waitingTimer = setTimeout(() => {
      const event = { type: 'delay' };
      run(() => {
        exitWaiting();
        scrollLog(machine.context, event, refs);
        machine.state = 'ready';
      });
    }, delays.pause(machine.context, event, refs));
  }
  function exitWaiting() {
    clearTimeout(waitingTimer);
    refs.status = null;
    for(const node of waitingStatus) {
      node.remove();
    }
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
    dom,
    get nodes() {
      const found = [];
      for(let node = first; node; node = node.nextSibling) {
        found.push(node);
        if(node === last) {
          break;
        }
      }
      return found;
    },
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
