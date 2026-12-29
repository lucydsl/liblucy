import { highlight } from './host.js';

// A value as HTML text, or an attribute's value.
function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
}

// The HTML a key shows with set:html: a string as it is, and nothing for
// null and undefined. A server has no DOM, so anything else is an error.
function html(value, name) {
  if(value == null) {
    return '';
  }
  if(typeof value !== 'string') {
    const kind = typeof value === 'object' ? 'an object' : 'a ' + typeof value;
    throw new TypeError('render(): set:html={' + name + '} has to be a string of HTML on the server, not ' + kind + '.');
  }
  return value;
}

export function createCell({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<pre class="code">${html(machine.context.code, 'code')}</pre><p class="note">${html(machine.context.source, 'source')}</p><svg><use xlink:href="#icon"></use></svg><!--[-->${machine.state === 'running' ? `<div class="output">${html(machine.context.output?.html, 'output.html')}</div>` : ''}<!--]-->`;
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    editing: {
      edit(event) {
        machine.context = { ...machine.context, code: highlight(machine.context, event) };
        machine.state = 'editing';
      },
      run() {
        machine.state = 'running';
      }
    },
    running: {
      done(event) {
        machine.context = { ...machine.context, output: event.data };
        machine.state = 'editing';
      }
    }
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'editing',
    context,
    render,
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
