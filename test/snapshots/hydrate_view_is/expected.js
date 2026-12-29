// Markup, parsed once into a fragment for the machines to clone.
function template(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

// The text node the server rendered for a key, after its <!--[--> marker,
// or an empty one put there if its text was empty.
function claimText(start) {
  let text = start.nextSibling;
  if(text.nodeType !== 3) {
    text = document.createTextNode('');
    start.after(text);
  }
  return text;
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

// An attribute bound to a key: there for true and other values, as
// written, and gone for false, null and undefined. aria- and data-
// attributes are strings, so true and false are written as words.
function attr(element, name, value) {
  if(typeof value === 'boolean' && /^(aria|data)-/.test(name)) {
    value = String(value);
  }
  if(value == null || value === false) {
    element.removeAttribute(name);
  } else {
    element.setAttribute(name, value === true ? '' : String(value));
  }
}

let tabsView;

export function createTabs({ context = {} } = {}) {
  tabsView ??= template('<button>Lucy</button><button>JS</button>');
  const dom = tabsView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const button = dom.firstChild;
  const button2 = button.nextSibling;
  attr(button, 'aria-selected', true);
  button.addEventListener('click', data => machine.send({ type: 'pick', data }));
  attr(button2, 'aria-selected', false);
  attr(button2, 'data-more', false);
  // What shows the machine's state, set again whenever it changes.
  function showState() {
    attr(button, 'aria-selected', machine.state === 'lucy');
    attr(button2, 'aria-selected', machine.state === 'js');
    attr(button2, 'data-more', (machine.state === 'more' || machine.state.startsWith('more.')));
  }

  const listeners = new Set();
  const states = {
    lucy: {
      pick() {
        machine.state = 'js';
        showState();
      }
    },
    js: {
      pick() {
        machine.state = 'lucy';
        showState();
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

let pageBusyStatusView;

export function createPage({ context = {}, hydrate } = {}) {
  const tabsEnd = clearRegion(hydrate.firstChild);
  const pre = tabsEnd.nextSibling;
  const span = pre.nextSibling;
  const div = span.nextSibling;
  const isText = claimText(span.firstChild);
  const statusSlot = clearRegion(div.firstChild);
  let tabsShown = context.tabs;
  if(tabsShown) {
    tabsEnd.before(...tabsShown.nodes);
  }
  let p;
  let isText2;
  let busyStatus;
  function makeBusyStatus() {
    pageBusyStatusView ??= template('<p><!></p>');
    const part = pageBusyStatusView.cloneNode(true);
    p = part.firstChild;
    const isMarker = p.firstChild;
    attr(p, 'hidden', machine.state !== 'busy');
    attr(p, 'data-tab', (machine.context.tabs?.state === 'more' || !!machine.context.tabs?.state?.startsWith('more.')));
    isText2 = document.createTextNode(String(machine.context.tabs?.state === 'more.b'));
    isMarker.replaceWith(isText2);
    return [...part.childNodes];
  }
  // What shows the machine's state, set again whenever it changes.
  function showState() {
    isText.data = String(machine.state !== 'idle');
    if(p) {
      attr(p, 'hidden', machine.state !== 'busy');
    }
  }
  // What shows the state of the machine kept in tabs, set again when it changes.
  let tabsState = context.tabs?.state;
  let tabsUnsubscribe = context.tabs?.subscribe(showTabsState);
  function showTabsState() {
    const state = machine.context.tabs?.state;
    if(state === tabsState) {
      return;
    }
    tabsState = state;
    attr(pre, 'hidden', state !== 'lucy');
    if(isText2) {
      isText2.data = String(state === 'more.b');
    }
    if(p) {
      attr(p, 'data-tab', (state === 'more' || !!state?.startsWith('more.')));
    }
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    idle: {
      go() {
        if(machine.context.tabs?.state === 'js') {
          enterBusy();
        }
      },
      drop() {
        machine.context.tabs?.stop();
        machine.context = { ...machine.context, tabs: null };
        for(const node of tabsShown?.nodes ?? []) {
          node.remove();
        }
        tabsShown = machine.context.tabs;
        if(tabsShown) {
          tabsEnd.before(...tabsShown.nodes);
        }
        tabsUnsubscribe?.();
        tabsUnsubscribe = machine.context.tabs?.subscribe(showTabsState);
        showTabsState();
      }
    },
    busy: {
      back() {
        exitBusy();
        enterIdle();
      }
    }
  };
  function enterIdle() {
    machine.state = 'idle';
    showState();
    machine.context.tabs?.stop();
    machine.context = { ...machine.context, tabs: createTabs().start() };
    for(const node of tabsShown?.nodes ?? []) {
      node.remove();
    }
    tabsShown = machine.context.tabs;
    if(tabsShown) {
      tabsEnd.before(...tabsShown.nodes);
    }
    tabsUnsubscribe?.();
    tabsUnsubscribe = machine.context.tabs?.subscribe(showTabsState);
    showTabsState();
  }
  function enterBusy() {
    machine.state = 'busy';
    showState();
    busyStatus ??= makeBusyStatus();
    statusSlot.before(...busyStatus);
  }
  function exitBusy() {
    for(const node of busyStatus) {
      node.remove();
    }
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  function run(step) {
    showTabsState();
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
          showTabsState();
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
