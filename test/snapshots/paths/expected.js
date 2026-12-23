import { isAdmin } from './util.js';

export function createProfile({ context = {} } = {}) {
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

export function createSession({ context = {}, parent } = {}) {
  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    idle: {
      login(event) {
        if(event.data?.ok) {
          machine.context = { ...machine.context, user: event.data?.user, name: event.data?.user?.name };
          machine.state = 'active';
        } else if(!event.data?.ok) {
          machine.context = { ...machine.context, error: event.data?.reason };
          machine.state = 'idle';
        }
      }
    },
    active: {
      rename(event) {
        if(!machine.context.locked) {
          {
            const context = { ...machine.context };
            context.name = event.data;
            context.copy = context.user?.name;
            machine.context = context;
          }
          machine.state = 'active';
        }
      },
      lock() {
        if(!machine.context.locked) {
          machine.context = { ...machine.context, locked: true };
          machine.state = 'active';
        }
      },
      unlock() {
        if(machine.context.user?.admin) {
          machine.context = { ...machine.context, locked: false };
          machine.state = 'active';
        }
      },
      promote(event) {
        if(isAdmin(machine.context, event) && !machine.context.user?.profile?.verified) {
          machine.context = { ...machine.context, level: machine.context.user?.profile?.level };
          machine.state = 'active';
        }
      },
      open(event) {
        machine.context.profile?.stop();
        machine.context = {
          ...machine.context,
          profile: createProfile({
            context: {
              name: machine.context.user?.name,
              email: event.data?.contact?.email
            }
          }).start()
        };
      },
      report() {
        parent?.send({ type: 'reported', data: machine.context.user?.name });
      },
      logout(event) {
        if(!event.data) {
          machine.state = 'idle';
        }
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
      if(machine.context.profile) {
        machine.context.profile.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
