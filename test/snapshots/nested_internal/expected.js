import { entered, left, leftA } from './host.js';

export function createPage({ context = {} } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    'live.a': {
      go: liveOnGo,
      deep: liveOnDeep,
      reset: liveOnReset
    },
    'live.b.one': {
      go: liveOnGo,
      deep: liveOnDeep,
      reset: liveOnReset
    },
    'live.b.two': {
      go: liveOnGo,
      deep: liveOnDeep,
      reset: liveOnReset
    }
  };
  function enterLive(event) {
    entered(machine.context, event);
    machine.state = 'live.a';
  }
  function exitLive(event) {
    if(machine.state === 'live.a') {
      exitLiveA(event);
    }
    left(machine.context, event);
  }
  function liveOnGo(event) {
    if(machine.state === 'live.a') {
      exitLiveA(event);
    }
    machine.state = 'live.b.one';
  }
  function liveOnDeep(event) {
    if(machine.state === 'live.a') {
      exitLiveA(event);
    }
    machine.state = 'live.b.two';
  }
  function liveOnReset(event) {
    exitLive(event);
    enterLive(event);
  }
  function exitLiveA(event) {
    leftA(machine.context, event);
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
    state: 'live.a',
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
      run(() => enterLive({ type: 'start' }));
      return machine;
    },
    stop() {
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
