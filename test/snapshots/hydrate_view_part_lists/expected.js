// Markup, parsed once into a fragment for the machines to clone.
function template(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

// Remove what the server rendered between a <!--[--> marker and its <!--]-->,
// a list's machines or a state's part, and return the <!--]-->.
function clearRegion(start) {
  let depth = 0;
  for(let node = start.nextSibling; ; node = start.nextSibling) {
    if(node.nodeType === 8) {
      if(node.data === '[') {
        depth++;
      } else if(node.data === ']' && depth-- === 0) {
        return node;
      }
    }
    node.remove();
  }
}

let itemView;

export function createItem({ context = {} } = {}) {
  itemView ??= template('<li><!></li>');
  const dom = itemView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const li = dom.firstChild;
  const textMarker = li.firstChild;
  textMarker.replaceWith(context.text ?? '');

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

let pageOpenBodyView;
let pageFlatBodyView;

export function createPage({ context = {}, hydrate } = {}) {
  const nodes = [...hydrate.childNodes];
  const main = hydrate.firstChild;
  const bodySlot = clearRegion(main.firstChild);
  let itemsEnd;
  let openBody;
  function makeOpenBody() {
    pageOpenBodyView ??= template('<ul><!></ul>');
    const part = pageOpenBodyView.cloneNode(true);
    const ul = part.firstChild;
    itemsEnd = ul.firstChild;
    for(const actor of machine.context.items ?? []) {
      itemsEnd.before(...actor.nodes);
    }
    return [...part.childNodes];
  }
  let logsEnd;
  let flatBody;
  let flatBodyStart;
  function makeFlatBody() {
    pageFlatBodyView ??= template('<!><!><p>end</p>');
    const part = pageFlatBodyView.cloneNode(true);
    flatBodyStart = part.firstChild;
    logsEnd = flatBodyStart.nextSibling;
    for(const actor of machine.context.logs ?? []) {
      logsEnd.before(...actor.nodes);
    }
    return part;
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
        if(itemsEnd) {
          itemsEnd.before(...machine.context.items.at(-1).nodes);
        }
      },
      close() {
        exitOpen();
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
        if(itemsEnd) {
          itemsEnd.before(...machine.context.items.at(-1).nodes);
        }
      },
      open() {
        enterOpen();
      },
      flat() {
        enterFlat();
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
        if(logsEnd) {
          logsEnd.before(...machine.context.logs.at(-1).nodes);
        }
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
        if(logsEnd) {
          logsEnd.before(...machine.context.logs.at(-1).nodes);
        }
      },
      wipe() {
        for(const actor of machine.context.logs ?? []) {
          actor.stop();
          for(const node of actor.nodes) {
            node.remove();
          }
        }
        machine.context = { ...machine.context, logs: [] };
      },
      back() {
        exitFlat();
        machine.state = 'closed';
      }
    }
  };
  function enterOpen() {
    machine.state = 'open';
    openBody ??= makeOpenBody();
    bodySlot.before(...openBody);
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
    if(itemsEnd) {
      itemsEnd.before(...machine.context.items.at(-1).nodes);
    }
  }
  function exitOpen() {
    for(const node of openBody) {
      node.remove();
    }
  }
  function enterFlat() {
    machine.state = 'flat';
    flatBody ??= makeFlatBody();
    bodySlot.before(flatBody);
  }
  function exitFlat() {
    while(bodySlot.previousSibling !== flatBodyStart) {
      flatBody.prepend(bodySlot.previousSibling);
    }
    flatBody.prepend(flatBodyStart);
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
