import { examplesOf, otherExamples } from './host.js';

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

export function createExampleOption({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  // In a select's list, selected is the select's value.
  function render(selected) {
    return `<option${attr('value', machine.context.value ?? '')}${attr('selected', selected !== undefined && String(selected ?? '') === String(machine.context.value ?? ''))}><!--[-->${escape(machine.context.title)}<!--]--></option>`;
  }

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
    render,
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

export function createPicker({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<select><!--[-->${(machine.context.examples ?? []).map(actor => actor.render(machine.context.example)).join('')}<!--]--></select>`;
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    ready: {
      choose(event) {
        machine.context = { ...machine.context, example: event.data };
      },
      swap(event) {
        for(const actor of machine.context.examples ?? []) {
          actor.stop();
        }
        machine.context = { ...machine.context, examples: [] };
        machine.context = {
          ...machine.context,
          examples: [
            ...(machine.context.examples ?? []),
            ...(otherExamples(machine.context, event) ?? []).map(item => createExampleOption({
              context: {
                value: item.value,
                title: item.title
              }
            }).start())
          ]
        };
      }
    }
  };
  function enterReady(event) {
    machine.state = 'ready';
    machine.context = {
      ...machine.context,
      examples: [
        ...(machine.context.examples ?? []),
        ...(examplesOf(machine.context, event) ?? []).map(item => createExampleOption({
          context: {
            value: item.value,
            title: item.title
          }
        }).start())
      ]
    };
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
      run(() => enterReady({ type: 'start' }));
      return machine;
    },
    stop() {
      for(const actor of machine.context.examples ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
