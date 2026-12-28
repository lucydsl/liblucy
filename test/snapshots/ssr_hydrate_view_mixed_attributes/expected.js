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

export function createChoice({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  // In a select's list, selected is the select's value.
  function render(selected) {
    return `<option value="opt-${escape(machine.context.label)}"${attr('selected', selected !== undefined && String(selected ?? '') === `opt-${machine.context.label ?? ''}`)}><!--[-->${escape(machine.context.label)}<!--]--></option>`;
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

export function createCard({ context = {} } = {}) {
  context = { status: 'idle', ...context };
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<div class="card card--${escape(machine.context.status)} ${escape(machine.context.focus)}" data-note="say &#34;hi&#34; &#38; ${escape(machine.context.user?.name)}" title="{x} ©"><a href="/u/${escape(machine.context.user?.id)}?tab=${escape(machine.context.status)}&#38;page=2"><!--[-->${escape(machine.context.user?.name)}<!--]--></a><input value="${escape(machine.context.status)}!"><select><!--[-->${(machine.context.choices ?? []).map(actor => actor.render(machine.context.status)).join('')}<!--]--></select><span class="fixed x 7"><!--[-->${machine.state === 'editing' ? `<p class="edit edit--${escape(machine.context.status)}">Editing <!--[-->${escape(machine.context.user?.name)}<!--]--></p>` : ''}<!--]--></span></div>`;
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    shown: {
      focus(event) {
        machine.context = { ...machine.context, focus: 'card--focused', status: event.data };
        machine.state = 'shown';
      },
      blur() {
        machine.context = { ...machine.context, focus: null };
        machine.state = 'shown';
      },
      rename(event) {
        machine.context = { ...machine.context, user: event.data };
        machine.state = 'editing';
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
        machine.state = 'shown';
      }
    },
    editing: {
      done() {
        machine.context = { ...machine.context, user: null };
        machine.state = 'shown';
      }
    }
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
