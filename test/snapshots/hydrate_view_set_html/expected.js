import { highlight } from './host.js';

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

// An element's content, from a key it shows with set:html: a string as
// HTML, a node as it is, and nothing for null and undefined.
function html(element, value) {
  if(value == null) {
    element.replaceChildren();
  } else if(typeof value.nodeType === 'number') {
    element.replaceChildren(value);
  } else {
    element.innerHTML = value;
  }
}

let cellRunningResultView;

export function createCell({ context = {}, hydrate } = {}) {
  const pre = hydrate.firstChild;
  const resultSlot = clearRegion(pre.nextSibling.nextSibling.nextSibling);
  let div;
  let runningResult;
  function makeRunningResult() {
    cellRunningResultView ??= template('<div class="output"></div>');
    const part = cellRunningResultView.cloneNode(true);
    div = part.firstChild;
    html(div, machine.context.output?.html);
    return [...part.childNodes];
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    editing: {
      edit(event) {
        machine.context = { ...machine.context, code: highlight(machine.context, event) };
        html(pre, machine.context.code);
        machine.state = 'editing';
      },
      run() {
        enterRunning();
      }
    },
    running: {
      done(event) {
        exitRunning();
        machine.context = { ...machine.context, output: event.data };
        if(div) {
          html(div, machine.context.output?.html);
        }
        machine.state = 'editing';
      }
    }
  };
  function enterRunning() {
    machine.state = 'running';
    runningResult ??= makeRunningResult();
    resultSlot.before(...runningResult);
  }
  function exitRunning() {
    for(const node of runningResult) {
      node.remove();
    }
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'editing',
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
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
