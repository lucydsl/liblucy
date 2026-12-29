// Compiled from Lucy by lucyc.
// @ts-nocheck

import { linesOf } from './host.js';

export type LineState = 'shown';
export interface LineInput {
  text: unknown;
  kind?: string;
  screen: unknown;
}

export interface CreateLineOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & LineInput = Record<string, any> & LineInput, TEvent extends { type: string } = { type: string }> {
  context: Partial<TContext> & LineInput;
}

export interface LineMachine<TContext extends Record<string, any> & LineInput = Record<string, any> & LineInput, TEvent extends { type: string } = { type: string }> {
  state: LineState;
  context: TContext;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: LineMachine<TContext, TEvent>) => void): () => void;
  start(): LineMachine<TContext, TEvent>;
  stop(): void;
}

export function createLine<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & LineInput = Record<string, any> & LineInput, TEvent extends { type: string } = { type: string }>(options: CreateLineOptions<TSide, TContext, TEvent>): LineMachine<TContext, TEvent>;
export function createLine({ context = {} }: any = {}): any {
  context = { kind: 'plain', ...context };
  const listeners = new Set<(machine: any) => void>();
  const states: Record<string, any> = {
    shown: {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine: any = {
    state: 'shown',
    context,
    send(event: any) {
      if(typeof event === 'string') {
        event = { type: event };
      }
      const handler = states[machine.state][event.type];
      if(handler) {
        handler(event);
        notify();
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
      listeners.clear();
    }
  };
  return machine;
}

export type ScreenState = 'ready';
export type ScreenEventName = 'print' | 'load' | 'reset';
export type ScreenContextKey = 'lines' | 'loading' | 'source';

export interface CreateScreenOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<ScreenContextKey, any> = Record<ScreenContextKey, any>, TEvent extends { type: ScreenEventName } = { type: ScreenEventName }> {
  context?: Partial<TContext>;
}

export interface ScreenMachine<TContext extends Record<ScreenContextKey, any> = Record<ScreenContextKey, any>, TEvent extends { type: ScreenEventName } = { type: ScreenEventName }> {
  state: ScreenState;
  context: TContext;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: ScreenMachine<TContext, TEvent>) => void): () => void;
  start(): ScreenMachine<TContext, TEvent>;
  stop(): void;
}

export function createScreen<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<ScreenContextKey, any> = Record<ScreenContextKey, any>, TEvent extends { type: ScreenEventName } = { type: ScreenEventName }>(options?: CreateScreenOptions<TSide, TContext, TEvent>): ScreenMachine<TContext, TEvent>;
export function createScreen({ context = {} }: any = {}): any {
  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  const states: Record<string, any> = {
    ready: {
      print(event: any) {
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
      load(event: any) {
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
      for(const actor of machine.context.lines ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}

export type HistoryState = 'ready';
export type HistoryEventName = 'fill';
export type HistoryContextKey = 'entries';

export interface CreateHistoryOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<HistoryContextKey, any> = Record<HistoryContextKey, any>, TEvent extends { type: HistoryEventName } = { type: HistoryEventName }> {
  context?: Partial<TContext>;
  assigns: {
    entriesOf: (context: TContext, event: Extract<TEvent, { type: 'fill' }>) => unknown;
  };
  parent?: unknown;
}

export interface HistoryMachine<TContext extends Record<HistoryContextKey, any> = Record<HistoryContextKey, any>, TEvent extends { type: HistoryEventName } = { type: HistoryEventName }> {
  state: HistoryState;
  context: TContext;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: HistoryMachine<TContext, TEvent>) => void): () => void;
  start(): HistoryMachine<TContext, TEvent>;
  stop(): void;
}

export function createHistory<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<HistoryContextKey, any> = Record<HistoryContextKey, any>, TEvent extends { type: HistoryEventName } = { type: HistoryEventName }>(options: CreateHistoryOptions<TSide, TContext, TEvent>): HistoryMachine<TContext, TEvent>;
export function createHistory({ assigns, context = {}, parent }: any = {}): any {
  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  const states: Record<string, any> = {
    ready: {
      fill(event: any) {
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
