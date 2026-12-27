import { inputValue } from './dom.js';

// A value as HTML text, or an attribute's value.
function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
}

// An attribute bound to a key: there for true and other values, as
// written, and left out for false, null and undefined.
function attr(name, value) {
  if(value == null || value === false) {
    return '';
  }
  return value === true ? ' ' + name : ' ' + name + '="' + escape(value) + '"';
}

export function createNote({ context = {} } = {}) {
  context = { custom: 'xl', ...context };
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<textarea>\n${escape(machine.context.text)}</textarea><textarea>Notes &amp; more</textarea><select><option value="s"${attr('selected', String(machine.context.size ?? '') === 's')}>Small</option><option value="m"${attr('selected', String(machine.context.size ?? '') === 'm')}>Medium</option><option${attr('selected', String(machine.context.size ?? '') === 'Large')}>Large</option><option${attr('value', machine.context.custom ?? '')}${attr('selected', String(machine.context.size ?? '') === String(machine.context.custom ?? ''))}>Custom</option></select>`;
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    editing: {
      input(event) {
        machine.context = { ...machine.context, text: inputValue(machine.context, event) };
      },
      pick(event) {
        machine.context = { ...machine.context, size: inputValue(machine.context, event) };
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
