import { linesOf } from './host.js';

export function createLine({ context = {} } = {}) {
  context = { kind: 'plain', ...context };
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

export function createScreen({ context = {} } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    ready: {
      print(event) {
        machine.context = {
          ...machine.context,
          lines: [
            ...(machine.context.lines ?? []),
            ...(event.data ?? []).map(item => createLine({
              context: {
                text: item.text,
                kind: item.style?.kind,
                screen: machine
              }
            }).start())
          ]
        };
        if(machine.context.lines?.length > 100) {
          for(const actor of machine.context.lines.slice(0, -100)) {
            actor.stop();
          }
          machine.context = { ...machine.context, lines: machine.context.lines.slice(-100) };
        }
      },
      load(event) {
        machine.context = { ...machine.context, loading: true, source: event.data };
        for(const actor of machine.context.lines ?? []) {
          actor.stop();
        }
        machine.context = { ...machine.context, lines: [] };
        machine.context = {
          ...machine.context,
          lines: [
            ...(machine.context.lines ?? []),
            ...(linesOf(machine.context, event) ?? []).map(item => createLine({
              context: {
                text: item,
                screen: machine.context.owner
              }
            }).start())
          ]
        };
        machine.context = { ...machine.context, loading: false };
      },
      reset() {
        for(const actor of machine.context.lines ?? []) {
          actor.stop();
        }
        machine.context = { ...machine.context, lines: [] };
      }
    }
  };
  function enterReady() {
    machine.state = 'ready';
    machine.context = {
      ...machine.context,
      lines: [
        ...(machine.context.lines ?? []),
        ...(machine.context.opening ?? []).map(item => createLine({
          context: {
            text: item,
            screen: machine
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
      for(const actor of machine.context.lines ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}

export function createHistory({ assigns, context = {}, parent } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    ready: {
      fill(event) {
        machine.context = {
          ...machine.context,
          entries: [
            ...(machine.context.entries ?? []),
            ...(assigns.entriesOf(machine.context, event) ?? []).map(item => createLine({
              context: {
                text: item.text,
                screen: parent
              }
            }).start())
          ]
        };
      }
    }
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'ready',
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
      notify();
      return machine;
    },
    stop() {
      for(const actor of machine.context.entries ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
