test/unit/view-kept-warnings/input.lucy:20:11: The view shows the machine kept in [link] more than once, but a machine's nodes can be in one place only: it is shown only in the first.
test/unit/view-kept-warnings/input.lucy:15:11: The view shows the machine kept in [link] more than once, but a machine's nodes can be in one place only: it is shown only in the first.
// Markup, parsed once into a fragment for the machines to clone.
function template(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

let panelView;

export function createPanel({ context = {} } = {}) {
  panelView ??= template('<p>panel</p>');
  const dom = panelView.cloneNode(true);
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
  pageView ??= template('<main><!></main><aside><!></aside><!>');
  const dom = pageView.cloneNode(true);
  const main = dom.firstChild;
  const aside = main.nextSibling;
  const bodySlot = aside.nextSibling;
  const linkEnd = main.firstChild;
  const linkEnd2 = aside.firstChild;
  let linkShown = context.link;
  if(linkShown) {
    linkEnd.before(...linkShown.nodes);
  }
  const first = dom.firstChild;
  const last = dom.lastChild;
  let openBody;
  function makeOpenBody() {
    pageOpenBodyView ??= template('<div><!></div>');
    const part = pageOpenBodyView.cloneNode(true);
    const div = part.firstChild;
    const linkEnd3 = div.firstChild;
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
    machine.context.link?.stop();
    machine.context = { ...machine.context, link: createPanel().start() };
    for(const node of linkShown?.nodes ?? []) {
      node.remove();
    }
    linkShown = machine.context.link;
    if(linkShown) {
      linkEnd.before(...linkShown.nodes);
    }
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
      if(machine.context.link) {
        machine.context.link.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
