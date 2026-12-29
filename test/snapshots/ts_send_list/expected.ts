// Compiled from Lucy by lucyc.
// @ts-nocheck

import { describe } from './host.js';

export type CellState = 'idle' | 'done';
export interface CellEvents {
  run: { type: 'run' };
  reset: { type: 'reset' };
  label: { type: 'label'; data: string };
  poke: { type: 'poke'; data: object };
}
export type CellEventName = keyof CellEvents;
export type CellEvent = CellEvents[CellEventName];
export type CellContextKey = 'name' | 'by';
export interface CellInput {
  id: unknown;
  notebook: unknown;
}
export interface CellEventData {
  name: string;
  by: object;
}

export interface CreateCellOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<CellContextKey, any> & CellInput = Record<CellContextKey, any> & CellInput> {
  context: { [K in keyof TContext]?: K extends keyof CellEventData ? (CellEventData[K] extends TContext[K] ? TContext[K] : TContext[K] extends CellEventData[K] ? never : CellEventData[K]) : TContext[K] } & CellInput;
  parent?: { send(event: { type: 'ran'; data?: unknown }): void };
}

export interface CellMachine<TContext extends Record<CellContextKey, any> & CellInput = Record<CellContextKey, any> & CellInput> {
  state: CellState;
  context: TContext;
  send(event: CellEvent | 'run' | 'reset'): void;
  subscribe(listener: (machine: CellMachine<TContext>) => void): () => void;
  start(): CellMachine<TContext>;
  stop(): void;
}

export function createCell<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<CellContextKey, any> & CellInput = Record<CellContextKey, any> & CellInput>(options: CreateCellOptions<TSide, TContext>): CellMachine<TContext>;
export function createCell({ context = {}, parent }: any = {}): any {
  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  const states: Record<string, any> = {
    idle: {
      run() {
        parent?.send({ type: 'ran', data: machine });
        machine.state = 'done';
      },
      reset() {
        machine.state = 'idle';
      },
      label(event: any) {
        machine.context = { ...machine.context, name: event.data };
      },
      poke(event: any) {
        machine.context = { ...machine.context, by: event.data };
      }
    },
    done: {
      reset() {
        machine.state = 'idle';
      }
    }
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine: any = {
    state: 'idle',
    context,
    send(event: any) {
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
    subscribe(listener: any) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      notify();
      return machine;
    },
    stop() {
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}

export type NotebookState = 'ready';
export type NotebookEventName = 'add' | 'runAll' | 'reset' | 'title' | 'rename' | 'named' | 'described' | 'symbol' | 'pokeAll' | 'focus' | 'ran';
export type NotebookContextKey = 'focused' | 'cells';

export interface CreateNotebookOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<NotebookContextKey, any> = Record<NotebookContextKey, any>, TEvent extends { type: NotebookEventName } = { type: NotebookEventName }> {
  context?: Partial<TContext>;
  assigns: {
    summarise: (context: TContext, event: Extract<TEvent, { type: 'symbol' }>) => unknown;
  };
}

export interface NotebookMachine<TContext extends Record<NotebookContextKey, any> = Record<NotebookContextKey, any>, TEvent extends { type: NotebookEventName } = { type: NotebookEventName }> {
  state: NotebookState;
  context: TContext;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: NotebookMachine<TContext, TEvent>) => void): () => void;
  start(): NotebookMachine<TContext, TEvent>;
  stop(): void;
}

export function createNotebook<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<NotebookContextKey, any> = Record<NotebookContextKey, any>, TEvent extends { type: NotebookEventName } = { type: NotebookEventName }>(options: CreateNotebookOptions<TSide, TContext, TEvent>): NotebookMachine<TContext, TEvent>;
export function createNotebook({ assigns, context = {} }: any = {}): any {
  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  const states: Record<string, any> = {
    ready: {
      add(event: any) {
        machine.context = {
          ...machine.context,
          cells: [
            ...(machine.context.cells ?? []),
            createCell({
              context: {
                id: event.data,
                notebook: machine
              },
              parent: machine
            }).start()
          ]
        };
      },
      runAll(event: any) {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'run', data: event.data });
        }
      },
      reset(event: any) {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'reset', data: event.data });
        }
      },
      title(event: any) {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'label', data: event.data });
        }
      },
      rename() {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'label', data: machine.context.title });
        }
      },
      named() {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'label', data: 'Untitled' });
        }
      },
      described(event: any) {
        {
          const data = describe(machine.context, event);
          for(const actor of machine.context.cells ?? []) {
            actor.send({ type: 'label', data });
          }
        }
      },
      symbol(event: any) {
        {
          const data = assigns.summarise(machine.context, event);
          for(const actor of machine.context.cells ?? []) {
            actor.send({ type: 'label', data });
          }
        }
      },
      pokeAll() {
        for(const actor of machine.context.cells ?? []) {
          actor.send({ type: 'poke', data: machine });
        }
      },
      focus(event: any) {
        machine.context.focused.send({ type: 'poke', data: event.data });
      },
      ran(event: any) {
        if(machine.context.cells?.includes(event.data)) {
          event.data.stop();
          machine.context = { ...machine.context, cells: machine.context.cells.filter(actor => actor !== event.data) };
        }
      }
    }
  };
  function enterReady() {
    machine.state = 'ready';
    machine.context.focused?.stop();
    machine.context = {
      ...machine.context,
      focused: createCell({
        context: {
          id: 'focus',
          notebook: machine
        },
        parent: machine
      }).start()
    };
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  function run(step: () => void) {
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
  const machine: any = {
    state: 'ready',
    context,
    send(event: any) {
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
    subscribe(listener: any) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      run(enterReady);
      return machine;
    },
    stop() {
      if(machine.context.focused) {
        machine.context.focused.stop();
      }
      for(const actor of machine.context.cells ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
