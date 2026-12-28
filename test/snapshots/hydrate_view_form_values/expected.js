import { inputValue } from './dom.js';


export function createNote({ context = {}, hydrate } = {}) {
  context = { custom: 'xl', ...context };
  const nodes = [...hydrate.childNodes];
  const textarea = hydrate.firstChild;
  const select = textarea.nextSibling.nextSibling;
  textarea.addEventListener('input', data => machine.send({ type: 'input', data }));
  textarea.value = context.text ?? '';
  select.addEventListener('change', data => machine.send({ type: 'pick', data }));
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
