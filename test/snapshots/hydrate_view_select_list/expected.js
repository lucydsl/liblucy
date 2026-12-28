import { examplesOf, otherExamples } from './host.js';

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

let exampleOptionView;

export function createExampleOption({ context = {} } = {}) {
  exampleOptionView ??= template('<option><!></option>');
  const dom = exampleOptionView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const option = dom.firstChild;
  const titleMarker = option.firstChild;
  option.value = context.value ?? '';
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


export function createPicker({ context = {}, hydrate } = {}) {
  const nodes = [...hydrate.childNodes];
  const select = hydrate.firstChild;
  const examplesEnd = clearRegion(select.firstChild);
  for(const actor of context.examples ?? []) {
    examplesEnd.before(...actor.nodes);
  }
  select.value = context.example ?? '';

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    ready: {
      choose(event) {
        machine.context = { ...machine.context, example: event.data };
        select.value = machine.context.example ?? '';
      },
      swap(event) {
        for(const actor of machine.context.examples ?? []) {
          actor.stop();
          for(const node of actor.nodes) {
            node.remove();
          }
        }
        machine.context = { ...machine.context, examples: [] };
        select.value = machine.context.example ?? '';
        {
          const added = (otherExamples(machine.context, event) ?? []).map(item => createExampleOption({
            context: {
              value: item.value,
              title: item.title
            }
          }).start());
          machine.context = { ...machine.context, examples: [...(machine.context.examples ?? []), ...added] };
          for(const actor of added) {
            examplesEnd.before(...actor.nodes);
          }
          select.value = machine.context.example ?? '';
        }
      }
    }
  };
  function enterReady(event) {
    machine.state = 'ready';
    {
      const added = (examplesOf(machine.context, event) ?? []).map(item => createExampleOption({
        context: {
          value: item.value,
          title: item.title
        }
      }).start());
      machine.context = { ...machine.context, examples: [...(machine.context.examples ?? []), ...added] };
      for(const actor of added) {
        examplesEnd.before(...actor.nodes);
      }
      select.value = machine.context.example ?? '';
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
