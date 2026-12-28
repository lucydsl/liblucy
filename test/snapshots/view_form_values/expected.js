import { inputValue } from './dom.js';

// Markup, parsed once into a fragment for the machines to clone.
function template(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

let noteView;

export function createNote({ context = {} } = {}) {
  context = { custom: 'xl', ...context };
  noteView ??= template('<textarea></textarea><textarea>Notes &amp; more</textarea><select><option value="s">Small</option><option value="m" selected>Medium</option><option>Large</option><option>Custom</option></select>');
  const dom = noteView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const textarea = dom.firstChild;
  const select = textarea.nextSibling.nextSibling;
  const option = select.firstChild.nextSibling.nextSibling.nextSibling;
  textarea.value = context.text ?? '';
  textarea.addEventListener('input', data => machine.send({ type: 'input', data }));
  select.addEventListener('change', data => machine.send({ type: 'pick', data }));
  option.value = context.custom ?? '';
  select.value = context.size ?? '';

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    editing: {
      input(event) {
        machine.context = { ...machine.context, text: inputValue(machine.context, event) };
        textarea.value = machine.context.text ?? '';
      },
      pick(event) {
        machine.context = { ...machine.context, size: inputValue(machine.context, event) };
        select.value = machine.context.size ?? '';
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
    dom,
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
