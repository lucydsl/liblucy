// Markup, parsed once into a fragment for the machines to clone.
function template(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

let cellView;

export function createCell({ context = {} } = {}) {
  context = { status: 'idle', ...context };
  cellView ??= template('<li class="cell"><code><!></code> <span class="status"><!></span></li>');
  const dom = cellView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const li = dom.firstChild;
  const code = li.firstChild;
  const span = code.nextSibling.nextSibling;
  const sourceMarker = code.firstChild;
  const statusMarker = span.firstChild;
  sourceMarker.replaceWith(context.source ?? '');
  const statusText = document.createTextNode(context.status ?? '');
  statusMarker.replaceWith(statusText);

  const listeners = new Set();
  const states = {
    idle: {
      run() {
        machine.context = { ...machine.context, status: 'running' };
        statusText.data = machine.context.status ?? '';
        machine.state = 'running';
      }
    },
    running: {
      clear() {
        machine.context = { ...machine.context, status: 'idle' };
        statusText.data = machine.context.status ?? '';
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
    dom,
    nodes,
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

let notebookView;

export function createNotebook({ context = {} } = {}) {
  notebookView ??= template('<button>Run all</button><button>Clear</button><ol><!></ol>');
  const dom = notebookView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const button = dom.firstChild;
  const button2 = button.nextSibling;
  const ol = button2.nextSibling;
  const cellsEnd = ol.firstChild;
  button.addEventListener('click', data => machine.send({ type: 'runAll', data }));
  button2.addEventListener('click', data => machine.send({ type: 'clearAll', data }));
  for(const actor of context.cells ?? []) {
    cellsEnd.before(...actor.nodes);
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
        cellsEnd.before(...machine.context.cells.at(-1).nodes);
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
      for(const actor of machine.context.cells ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
