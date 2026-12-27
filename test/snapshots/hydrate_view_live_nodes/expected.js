import { first } from './host.js';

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

let itemsView;
let itemsNotedNoteView;

export function createItems({ context = {} } = {}) {
  itemsView ??= template('<!><!><!>');
  const dom = itemsView.cloneNode(true);
  const first2 = dom.firstChild;
  const listEnd = first2.nextSibling;
  const noteSlot = listEnd.nextSibling;
  for(const actor of context.list ?? []) {
    listEnd.before(...actor.nodes);
  }
  const last = dom.lastChild;
  let notedNote;
  function makeNotedNote() {
    itemsNotedNoteView ??= template('<li>noted</li>');
    const part = itemsNotedNoteView.cloneNode(true);
    return [...part.childNodes];
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    filling: {},
    shown: {
      more() {
        machine.context = {
          ...machine.context,
          list: [
            ...(machine.context.list ?? []),
            createItem({
              context: {
                text: 'more'
              }
            }).start()
          ]
        };
        listEnd.before(...machine.context.list.at(-1).nodes);
      },
      note() {
        enterNoted();
      }
    },
    noted: {}
  };
  function enterFilling(event) {
    machine.state = 'filling';
    machine.context = {
      ...machine.context,
      list: [
        ...(machine.context.list ?? []),
        createItem({
          context: {
            text: first(machine.context, event)
          }
        }).start()
      ]
    };
    listEnd.before(...machine.context.list.at(-1).nodes);
    machine.state = 'shown';
  }
  function enterNoted() {
    machine.state = 'noted';
    notedNote ??= makeNotedNote();
    noteSlot.before(...notedNote);
  }
  function exitNoted() {
    for(const node of notedNote) {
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
    state: 'filling',
    context,
    dom,
    get nodes() {
      const found = [];
      for(let node = first2; node; node = node.nextSibling) {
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
      run(() => enterFilling({ type: 'start' }));
      return machine;
    },
    stop() {
      for(const actor of machine.context.list ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}

let namedView;

export function createNamed({ context = {} } = {}) {
  namedView ??= template('<!><b>!</b>');
  const dom = namedView.cloneNode(true);
  const nameMarker = dom.firstChild;
  const nameText = document.createTextNode(context.name ?? '');
  nameMarker.replaceWith(nameText);
  const first2 = dom.firstChild;
  const last = dom.lastChild;

  const listeners = new Set();
  const states = {
    shown: {
      rename(event) {
        machine.context = { ...machine.context, name: event.data };
        nameText.data = machine.context.name ?? '';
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
    get nodes() {
      const found = [];
      for(let node = first2; node; node = node.nextSibling) {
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

let partedView;
let partedOnBodyView;

export function createParted({ context = {} } = {}) {
  partedView ??= template('<!><!>');
  const dom = partedView.cloneNode(true);
  const first2 = dom.firstChild;
  const bodySlot = first2.nextSibling;
  const last = dom.lastChild;
  let onBody;
  function makeOnBody() {
    partedOnBodyView ??= template(' <li>part</li> ');
    const part = partedOnBodyView.cloneNode(true);
    return [...part.childNodes];
  }

  const listeners = new Set();
  const states = {
    on: {}
  };
  function enterOn() {
    machine.state = 'on';
    onBody ??= makeOnBody();
    bodySlot.before(...onBody);
  }
  function exitOn() {
    for(const node of onBody) {
      node.remove();
    }
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'on',
    context,
    dom,
    get nodes() {
      const found = [];
      for(let node = first2; node; node = node.nextSibling) {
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
      enterOn();
      notify();
      return machine;
    },
    stop() {
      listeners.clear();
    }
  };
  return machine;
}


export function createPage({ context = {}, hydrate } = {}) {
  const nodes = [...hydrate.childNodes];
  const ul = hydrate.firstChild;
  const p = ul.nextSibling;
  const ol = p.nextSibling;
  const listsEnd = clearRegion(ul.firstChild);
  const namesEnd = clearRegion(p.firstChild);
  const partsEnd = clearRegion(ol.firstChild);
  for(const actor of context.lists ?? []) {
    listsEnd.before(...actor.nodes);
  }
  for(const actor of context.names ?? []) {
    namesEnd.before(...actor.nodes);
  }
  for(const actor of context.parts ?? []) {
    partsEnd.before(...actor.nodes);
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    ready: {
      drop(event) {
        if(machine.context.lists?.includes(event.data)) {
          event.data.stop();
          machine.context = { ...machine.context, lists: machine.context.lists.filter(actor => actor !== event.data) };
          for(const node of event.data.nodes) {
            node.remove();
          }
        }
      }
    }
  };
  function enterReady() {
    machine.state = 'ready';
    {
      const context = { ...machine.context };
      context.lists = [
        ...(context.lists ?? []),
        createItems().start()
      ];
      context.names = [
        ...(context.names ?? []),
        createNamed({
          context: {
            name: 'x'
          }
        }).start()
      ];
      context.parts = [
        ...(context.parts ?? []),
        createParted().start()
      ];
      machine.context = context;
    }
    listsEnd.before(...machine.context.lists.at(-1).nodes);
    namesEnd.before(...machine.context.names.at(-1).nodes);
    partsEnd.before(...machine.context.parts.at(-1).nodes);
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
      run(enterReady);
      return machine;
    },
    stop() {
      for(const actor of machine.context.lists ?? []) {
        actor.stop();
      }
      for(const actor of machine.context.names ?? []) {
        actor.stop();
      }
      for(const actor of machine.context.parts ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
