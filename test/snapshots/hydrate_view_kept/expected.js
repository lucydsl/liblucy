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

let runnerView;

export function createRunner({ context = {} } = {}) {
  runnerView ??= template('<p class="runner"><!> <button>Finish</button></p>');
  const dom = runnerView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const p = dom.firstChild;
  const labelMarker = p.firstChild;
  const button = labelMarker.nextSibling.nextSibling;
  labelMarker.replaceWith(context.label ?? '');
  button.addEventListener('click', data => machine.send({ type: 'finish', data }));

  const listeners = new Set();
  const states = {
    running: {
      finish() {
        machine.state = 'finished';
      }
    },
    finished: {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'running',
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


export function createConsole({ context = {}, hydrate } = {}) {
  const nodes = [...hydrate.childNodes];
  const section = hydrate.firstChild;
  const linkEnd = clearRegion(section.firstChild.nextSibling);
  let linkShown = context.link;
  if(linkShown) {
    linkEnd.before(...linkShown.nodes);
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    idle: {
      run(event) {
        machine.context.link?.stop();
        machine.context = {
          ...machine.context,
          link: createRunner({
            context: {
              label: event.data
            }
          }).start()
        };
        for(const node of linkShown?.nodes ?? []) {
          node.remove();
        }
        linkShown = machine.context.link;
        if(linkShown) {
          linkEnd.before(...linkShown.nodes);
        }
        machine.state = 'running';
      }
    },
    running: {
      run(event) {
        machine.context.link?.stop();
        machine.context = {
          ...machine.context,
          link: createRunner({
            context: {
              label: event.data
            }
          }).start()
        };
        for(const node of linkShown?.nodes ?? []) {
          node.remove();
        }
        linkShown = machine.context.link;
        if(linkShown) {
          linkEnd.before(...linkShown.nodes);
        }
      },
      exit() {
        machine.context.link?.stop();
        machine.context = { ...machine.context, link: null };
        for(const node of linkShown?.nodes ?? []) {
          node.remove();
        }
        linkShown = machine.context.link;
        if(linkShown) {
          linkEnd.before(...linkShown.nodes);
        }
        machine.state = 'idle';
      },
      forget() {
        machine.context = { ...machine.context, link: null };
        for(const node of linkShown?.nodes ?? []) {
          node.remove();
        }
        linkShown = machine.context.link;
        if(linkShown) {
          linkEnd.before(...linkShown.nodes);
        }
        machine.state = 'idle';
      }
    }
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'idle',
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
      if(machine.context.link) {
        machine.context.link.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
