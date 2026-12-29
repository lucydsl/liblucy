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

let panelView;

export function createPanel({ context = {} } = {}) {
  panelView ??= template('<h3><!></h3>');
  const dom = panelView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const h3 = dom.firstChild;
  const titleMarker = h3.firstChild;
  titleMarker.replaceWith(context.title ?? '');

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

let pageOpenMainView;

export function createPage({ context = {}, hydrate } = {}) {
  const headerEnd = clearRegion(hydrate.firstChild);
  const main = headerEnd.nextSibling;
  const mainSlot = clearRegion(main.firstChild);
  let headerShown = context.header;
  if(headerShown) {
    headerEnd.before(...headerShown.nodes);
  }
  let bodyEnd;
  let bodyShown;
  let openMain;
  let openMainStart;
  function makeOpenMain() {
    pageOpenMainView ??= template('<!><!><p>end</p>');
    const part = pageOpenMainView.cloneNode(true);
    openMainStart = part.firstChild;
    bodyEnd = openMainStart.nextSibling;
    bodyShown = machine.context.body;
    if(bodyShown) {
      bodyEnd.before(...bodyShown.nodes);
    }
    return part;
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
        if(bodyEnd) {
          for(const node of bodyShown?.nodes ?? []) {
            node.remove();
          }
          bodyShown = machine.context.body;
          if(bodyShown) {
            bodyEnd.before(...bodyShown.nodes);
          }
        }
      },
      open() {
        enterOpen();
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
        if(bodyEnd) {
          for(const node of bodyShown?.nodes ?? []) {
            node.remove();
          }
          bodyShown = machine.context.body;
          if(bodyShown) {
            bodyEnd.before(...bodyShown.nodes);
          }
        }
      },
      close() {
        exitOpen();
        enterClosed();
      },
      hide() {
        machine.context.body?.stop();
        machine.context = { ...machine.context, body: null };
        if(bodyEnd) {
          for(const node of bodyShown?.nodes ?? []) {
            node.remove();
          }
          bodyShown = machine.context.body;
          if(bodyShown) {
            bodyEnd.before(...bodyShown.nodes);
          }
        }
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
    for(const node of headerShown?.nodes ?? []) {
      node.remove();
    }
    headerShown = machine.context.header;
    if(headerShown) {
      headerEnd.before(...headerShown.nodes);
    }
  }
  function enterOpen() {
    machine.state = 'open';
    openMain ??= makeOpenMain();
    mainSlot.before(openMain);
  }
  function exitOpen() {
    while(mainSlot.previousSibling !== openMainStart) {
      openMain.prepend(mainSlot.previousSibling);
    }
    openMain.prepend(openMainStart);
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
    get nodes() {
      return [...hydrate.childNodes];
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
