// Markup, parsed once into a fragment for the machines to clone.
function template(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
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

let cardView;
let cardEditingEditView;

export function createCard({ context = {} } = {}) {
  context = { status: 'idle', ...context };
  cardView ??= template('<div title="{x} ©"><a><!></a><input><select><!></select><span class="fixed x 7"><!></span></div>');
  const dom = cardView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const div = dom.firstChild;
  const a = div.firstChild;
  const input = a.nextSibling;
  const select = input.nextSibling;
  const span = select.nextSibling;
  const userMarker = a.firstChild;
  const choicesEnd = select.firstChild;
  const editSlot = span.firstChild;
  div.setAttribute('class', `card card--${context.status ?? ''} ${context.focus ?? ''}`);
  div.setAttribute('data-note', `say "hi" & ${context.user?.name ?? ''}`);
  a.setAttribute('href', `/u/${context.user?.id ?? ''}?tab=${context.status ?? ''}&page=2`);
  const userText = document.createTextNode(context.user?.name ?? '');
  userMarker.replaceWith(userText);
  input.value = `${context.status ?? ''}!`;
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
    const userMarker2 = p.firstChild.nextSibling;
    p.setAttribute('class', `edit edit--${machine.context.status ?? ''}`);
    userText2 = document.createTextNode(machine.context.user?.name ?? '');
    userMarker2.replaceWith(userText2);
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
        div.setAttribute('data-note', `say "hi" & ${machine.context.user?.name ?? ''}`);
        a.setAttribute('href', `/u/${machine.context.user?.id ?? ''}?tab=${machine.context.status ?? ''}&page=2`);
        userText.data = machine.context.user?.name ?? '';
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
        div.setAttribute('data-note', `say "hi" & ${machine.context.user?.name ?? ''}`);
        a.setAttribute('href', `/u/${machine.context.user?.id ?? ''}?tab=${machine.context.status ?? ''}&page=2`);
        userText.data = machine.context.user?.name ?? '';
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
      for(const actor of machine.context.choices ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
