test/unit/view-warnings/input.lucy:22:12: The view has {part(body)} more than once; only the first is used.
test/unit/view-warnings/input.lucy:15:10: The view shows the list [items] more than once, but a machine's nodes can be in one place only: it is shown only in the first.
test/unit/view-warnings/input.lucy:16:11: A part of a view can't have parts of its own.
// Markup, parsed once into a fragment for the machines to clone.
function template(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

let itemView;

export function createItem({ context = {} } = {}) {
  itemView ??= template('<li>item</li>');
  const dom = itemView.cloneNode(true);
  const nodes = [...dom.childNodes];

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

let pageView;
let pageOpenBodyView;

export function createPage({ context = {} } = {}) {
  pageView ??= template('<ul><!></ul><!><footer><!></footer>');
  const dom = pageView.cloneNode(true);
  const ul = dom.firstChild;
  const bodySlot = ul.nextSibling;
  const footer = bodySlot.nextSibling;
  const itemsEnd = ul.firstChild;
  const bodySlot2 = footer.firstChild;
  for(const actor of context.items ?? []) {
    itemsEnd.before(...actor.nodes);
  }
  const first = dom.firstChild;
  const last = dom.lastChild;
  let openBody;
  function makeOpenBody() {
    pageOpenBodyView ??= template('<ol><!></ol><div><!></div>');
    const part = pageOpenBodyView.cloneNode(true);
    const ol = part.firstChild;
    const div = ol.nextSibling;
    const itemsEnd2 = ol.firstChild;
    const innerSlot = div.firstChild;
    return [...part.childNodes];
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    open: {}
  };
  function enterOpen() {
    machine.state = 'open';
    openBody ??= makeOpenBody();
    bodySlot.before(...openBody);
    machine.context = {
      ...machine.context,
      items: [
        ...(machine.context.items ?? []),
        createItem().start()
      ]
    };
    itemsEnd.before(...machine.context.items.at(-1).nodes);
  }
  function exitOpen() {
    for(const node of openBody) {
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
    state: 'open',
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
      run(enterOpen);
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
