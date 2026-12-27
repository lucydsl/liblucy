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
// written, and gone for false, null and undefined.
function attr(element, name, value) {
  if(value == null || value === false) {
    element.removeAttribute(name);
  } else {
    element.setAttribute(name, value === true ? '' : String(value));
  }
}

let itemView;

export function createItem({ context = {} } = {}) {
  context = { title: 'Untitled', ...context };
  itemView ??= template('<li class="item" data-kind="todo"><!></li>');
  const dom = itemView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const li = dom.firstChild;
  const titleMarker = li.firstChild;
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

let timerRunningStatusView;

export function createTimer({ context = {}, hydrate } = {}) {
  context = { label: 'Timer', ...context };
  const p = hydrate.firstChild.nextSibling;
  const button = p.nextSibling;
  const button2 = button.nextSibling;
  const input = button2.nextSibling;
  const statusSlot = clearRegion(input.nextSibling);
  const ul = statusSlot.nextSibling;
  const runningText = claimText(p.firstChild.nextSibling);
  const userText = claimText(runningText.nextSibling.nextSibling.nextSibling);
  const itemsText = claimText(userText.nextSibling.nextSibling.nextSibling);
  const itemsEnd = clearRegion(ul.firstChild);
  button.addEventListener('click', data => machine.send({ type: 'start', data }));
  button2.addEventListener('click', data => machine.send({ type: 'stop', data }));
  for(const actor of context.items ?? []) {
    itemsEnd.before(...actor.nodes);
  }
  let p2;
  let userText2;
  let runningStatus;
  function makeRunningStatus() {
    timerRunningStatusView ??= template('<p class="status"><!> is timing</p>');
    const part = timerRunningStatusView.cloneNode(true);
    p2 = part.firstChild;
    const userMarker = p2.firstChild;
    attr(p2, 'hidden', !machine.context.user?.active);
    userText2 = document.createTextNode(machine.context.user?.name ?? '');
    userMarker.replaceWith(userText2);
    return [...part.childNodes];
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    idle: {
      start(event) {
        machine.context = { ...machine.context, running: true, user: event.data };
        runningText.data = machine.context.running ?? '';
        attr(p, 'hidden', !machine.context.running);
        attr(button, 'disabled', machine.context.running);
        attr(button2, 'disabled', !machine.context.running);
        input.checked = !machine.context.running;
        userText.data = machine.context.user?.name ?? '';
        input.value = machine.context.user?.name ?? '';
        if(userText2) {
          userText2.data = machine.context.user?.name ?? '';
        }
        if(p2) {
          attr(p2, 'hidden', !machine.context.user?.active);
        }
        enterRunning();
      }
    },
    running: {
      stop() {
        exitRunning();
        machine.context = { ...machine.context, running: false };
        runningText.data = machine.context.running ?? '';
        attr(p, 'hidden', !machine.context.running);
        attr(button, 'disabled', machine.context.running);
        attr(button2, 'disabled', !machine.context.running);
        input.checked = !machine.context.running;
        machine.state = 'idle';
      },
      add() {
        machine.context = {
          ...machine.context,
          items: [
            ...(machine.context.items ?? []),
            createItem().start()
          ]
        };
        itemsEnd.before(...machine.context.items.at(-1).nodes);
        itemsText.data = machine.context.items?.length ?? '';
      },
      drop(event) {
        if(machine.context.items?.includes(event.data)) {
          event.data.stop();
          machine.context = { ...machine.context, items: machine.context.items.filter(actor => actor !== event.data) };
          for(const node of event.data.nodes) {
            node.remove();
          }
          itemsText.data = machine.context.items?.length ?? '';
        }
      }
    }
  };
  function enterRunning() {
    machine.state = 'running';
    runningStatus ??= makeRunningStatus();
    statusSlot.before(...runningStatus);
  }
  function exitRunning() {
    for(const node of runningStatus) {
      node.remove();
    }
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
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
      for(const actor of machine.context.items ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
