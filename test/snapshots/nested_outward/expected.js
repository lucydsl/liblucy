import { save, logEnterClosed, logExitEditing } from './actions.js';

export default function createMachine({ context = {} } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  let editingSavingPromise;
  const states = {
    closed: {
      open() {
        machine.state = 'editing.confirming';
      }
    },
    'editing.confirming': {
      confirm(event) {
        enterEditingSaving(event);
      },
      close: editingOnClose
    },
    'editing.saving': {
      close: editingOnClose
    }
  };
  function enterClosed(event) {
    machine.state = 'closed';
    logEnterClosed(machine.context, event);
  }
  function exitEditing(event) {
    if(machine.state === 'editing.saving') {
      exitEditingSaving();
    }
    logExitEditing(machine.context, event);
  }
  function editingOnClose(event) {
    exitEditing(event);
    enterClosed(event);
  }
  function enterEditingSaving(event) {
    machine.state = 'editing.saving';
    const promise = save(machine.context, event);
    editingSavingPromise = promise;
    promise.then(data => {
      if(editingSavingPromise !== promise) return;
      const event = { type: 'done', data };
      run(() => {
        exitEditing(event);
        enterClosed(event);
      });
    });
  }
  function exitEditingSaving() {
    editingSavingPromise = undefined;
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
    state: 'closed',
    context,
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
      run(() => enterClosed({ type: 'start' }));
      return machine;
    },
    stop() {
      editingSavingPromise = undefined;
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
