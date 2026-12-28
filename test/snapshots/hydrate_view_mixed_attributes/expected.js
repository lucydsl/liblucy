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

let choiceView;

export function createChoice({ context = {} } = {}) {
  choiceView ??= template('<option><!></option>');
  const dom = choiceView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const option = dom.firstChild;
  const labelMarker = option.firstChild;
  option.value = `opt-${context.label ?? ''}`;
  labelMarker.replaceWith(context.label ?? '');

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

let cardEditingEditView;

export function createCard({ context = {}, hydrate } = {}) {
  context = { status: 'idle', ...context };
  const nodes = [...hydrate.childNodes];
  const div = hydrate.firstChild;
  const a = div.firstChild;
  const input = a.nextSibling;
  const select = input.nextSibling;
  const span = select.nextSibling;
  const userText = claimText(a.firstChild);
  const choicesEnd = clearRegion(select.firstChild);
  const editSlot = clearRegion(span.firstChild);
  for(const actor of context.choices ?? []) {
    choicesEnd.before(...actor.nodes);
  }
  select.value = context.status ?? '';
  let p;
  let userText2;
  let editingEdit;
  function makeEditingEdit() {
    cardEditingEditView ??= template('<p>Editing <!></p>');
    const part = cardEditingEditView.cloneNode(true);
    p = part.firstChild;
    const userMarker = p.firstChild.nextSibling;
    p.setAttribute('class', `edit edit--${machine.context.status ?? ''}`);
    userText2 = document.createTextNode(machine.context.user?.name ?? '');
    userMarker.replaceWith(userText2);
    return [...part.childNodes];
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    shown: {
      focus(event) {
        machine.context = { ...machine.context, focus: 'card--focused', status: event.data };
        div.setAttribute('class', `card card--${machine.context.status ?? ''} ${machine.context.focus ?? ''}`);
        a.setAttribute('href', `/u/${machine.context.user?.id ?? ''}?tab=${machine.context.status ?? ''}&page=2`);
        input.value = `${machine.context.status ?? ''}!`;
        select.value = machine.context.status ?? '';
        if(p) {
          p.setAttribute('class', `edit edit--${machine.context.status ?? ''}`);
        }
        machine.state = 'shown';
      },
      blur() {
        machine.context = { ...machine.context, focus: null };
        div.setAttribute('class', `card card--${machine.context.status ?? ''} ${machine.context.focus ?? ''}`);
        machine.state = 'shown';
      },
      rename(event) {
        machine.context = { ...machine.context, user: event.data };
        userText.data = machine.context.user?.name ?? '';
        div.setAttribute('data-note', `say "hi" & ${machine.context.user?.name ?? ''}`);
        a.setAttribute('href', `/u/${machine.context.user?.id ?? ''}?tab=${machine.context.status ?? ''}&page=2`);
        if(userText2) {
          userText2.data = machine.context.user?.name ?? '';
        }
        enterEditing();
      },
      add(event) {
        machine.context = {
          ...machine.context,
          choices: [
            ...(machine.context.choices ?? []),
            createChoice({
              context: {
                label: event.data
              }
            }).start()
          ]
        };
        choicesEnd.before(...machine.context.choices.at(-1).nodes);
        select.value = machine.context.status ?? '';
        machine.state = 'shown';
      }
    },
    editing: {
      done() {
        exitEditing();
        machine.context = { ...machine.context, user: null };
        userText.data = machine.context.user?.name ?? '';
        div.setAttribute('data-note', `say "hi" & ${machine.context.user?.name ?? ''}`);
        a.setAttribute('href', `/u/${machine.context.user?.id ?? ''}?tab=${machine.context.status ?? ''}&page=2`);
        if(userText2) {
          userText2.data = machine.context.user?.name ?? '';
        }
        machine.state = 'shown';
      }
    }
  };
  function enterEditing() {
    machine.state = 'editing';
    editingEdit ??= makeEditingEdit();
    editSlot.before(...editingEdit);
  }
  function exitEditing() {
    for(const node of editingEdit) {
      node.remove();
    }
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'shown',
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
      for(const actor of machine.context.choices ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
