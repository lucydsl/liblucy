import { diagnosticsOf } from './host.js';

// A value as HTML text, or an attribute's value.
function escape(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
}

export function createProblem({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<li><span class="where"><!--[-->${escape(machine.context.where)}<!--]--></span> <!--[-->${escape(machine.context.text)}<!--]--></li>`;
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

export function createReport({ context = {} } = {}) {
  // The view as HTML, from the machine's state and context now.
  function render() {
    return `<p class="count"><!--[-->${escape(machine.context.problems?.length)}<!--]--> problems</p><ol><!--[-->${(machine.context.problems ?? []).map(actor => actor.render()).join('')}<!--]--></ol>`;
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    ready: {
      compiled(event) {
        for(const actor of machine.context.problems ?? []) {
          actor.stop();
        }
        machine.context = { ...machine.context, problems: [] };
        machine.context = {
          ...machine.context,
          problems: [
            ...(machine.context.problems ?? []),
            ...(diagnosticsOf(machine.context, event) ?? []).map(item => createProblem({
              context: {
                where: item.line,
                text: item.message
              }
            }).start())
          ]
        };
      },
      more(event) {
        machine.context = {
          ...machine.context,
          problems: [
            ...(machine.context.problems ?? []),
            ...(event.data ?? []).map(item => createProblem({
              context: {
                where: item.line,
                text: item.message
              }
            }).start())
          ]
        };
        if(machine.context.problems?.length > 5) {
          for(const actor of machine.context.problems.slice(0, -5)) {
            actor.stop();
          }
          machine.context = { ...machine.context, problems: machine.context.problems.slice(-5) };
        }
      },
      log(event) {
        machine.context = {
          ...machine.context,
          history: [
            ...(machine.context.history ?? []),
            ...(event.data ?? []).map(item => createProblem({
              context: {
                where: 'log',
                text: item
              }
            }).start())
          ]
        };
        if(machine.context.history?.length > 2) {
          for(const actor of machine.context.history.slice(0, -2)) {
            actor.stop();
          }
          machine.context = { ...machine.context, history: machine.context.history.slice(-2) };
        }
      },
      fixed() {
        for(const actor of machine.context.problems ?? []) {
          actor.stop();
        }
        machine.context = { ...machine.context, problems: [] };
        for(const actor of machine.context.history ?? []) {
          actor.stop();
        }
        machine.context = { ...machine.context, history: [] };
      }
    }
  };
  function enterReady() {
    machine.state = 'ready';
    machine.context = {
      ...machine.context,
      problems: [
        ...(machine.context.problems ?? []),
        ...(machine.context.diagnostics ?? []).map(item => createProblem({
          context: {
            where: item.line,
            text: item.message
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
      run(enterReady);
      return machine;
    },
    stop() {
      for(const actor of machine.context.problems ?? []) {
        actor.stop();
      }
      for(const actor of machine.context.history ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
