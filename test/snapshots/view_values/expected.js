// Markup, parsed once into a fragment for the machines to clone.
function template(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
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

let timerView;
let timerRunningStatusView;

export function createTimer({ context = {} } = {}) {
  context = { label: 'Timer', ...context };
  timerView ??= template('<h1 title="Say &quot;hi&quot; &amp; go" data-size="3" open><!> &lt;3</h1><p>Running: <!> for <!>, <!> items</p><button type="button">Start</button><button type="button">Stop</button><input type="checkbox"><!><ul><!></ul>42');
  const dom = timerView.cloneNode(true);
  const h1 = dom.firstChild;
  const p = h1.nextSibling;
  const button = p.nextSibling;
  const button2 = button.nextSibling;
  const input = button2.nextSibling;
  const statusSlot = input.nextSibling;
  const ul = statusSlot.nextSibling;
  const labelMarker = h1.firstChild;
  const runningMarker = p.firstChild.nextSibling;
  const userMarker = runningMarker.nextSibling.nextSibling;
  const itemsMarker = userMarker.nextSibling.nextSibling;
  const itemsEnd = ul.firstChild;
  labelMarker.replaceWith(context.label ?? '');
  attr(p, 'hidden', !context.running);
  const runningText = document.createTextNode(context.running ?? '');
  runningMarker.replaceWith(runningText);
  const userText = document.createTextNode(context.user?.name ?? '');
  userMarker.replaceWith(userText);
  const itemsText = document.createTextNode(context.items?.length ?? '');
  itemsMarker.replaceWith(itemsText);
  attr(button, 'disabled', context.running);
  button.addEventListener('click', data => machine.send({ type: 'start', data }));
  attr(button2, 'disabled', !context.running);
  button2.addEventListener('click', data => machine.send({ type: 'stop', data }));
  input.checked = !context.running;
  input.value = context.user?.name ?? '';
  for(const actor of context.items ?? []) {
    itemsEnd.before(...actor.nodes);
  }
  const first = dom.firstChild;
  const last = dom.lastChild;
  let p2;
  let userText2;
  let runningStatus;
  function makeRunningStatus() {
    timerRunningStatusView ??= template('<p class="status"><!> is timing</p>');
    const part = timerRunningStatusView.cloneNode(true);
    p2 = part.firstChild;
    const userMarker2 = p2.firstChild;
    attr(p2, 'hidden', !machine.context.user?.active);
    userText2 = document.createTextNode(machine.context.user?.name ?? '');
    userMarker2.replaceWith(userText2);
    return [...part.childNodes];
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    idle: {
      start(event) {
        machine.context = { ...machine.context, running: true, user: event.data };
        attr(p, 'hidden', !machine.context.running);
        runningText.data = machine.context.running ?? '';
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
        attr(p, 'hidden', !machine.context.running);
        runningText.data = machine.context.running ?? '';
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
      for(const actor of machine.context.items ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
