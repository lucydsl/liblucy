// Compiled from Lucy by lucyc.
// @ts-nocheck

export type TimerState = 'idle';
export type TimerEventName = 'start';
export type TimerContextKey = 'running';
export interface TimerInput {
  label?: string;
  seconds?: number;
  running?: boolean;
  owner: unknown;
}

export interface CreateTimerOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<TimerContextKey, any> & TimerInput = Record<TimerContextKey, any> & TimerInput, TEvent extends { type: TimerEventName } = { type: TimerEventName }> {
  context: Partial<TContext> & TimerInput;
}

export interface TimerMachine<TContext extends Record<TimerContextKey, any> & TimerInput = Record<TimerContextKey, any> & TimerInput, TEvent extends { type: TimerEventName } = { type: TimerEventName }> {
  state: TimerState;
  context: TContext;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TimerMachine<TContext, TEvent>) => void): () => void;
  start(): TimerMachine<TContext, TEvent>;
  stop(): void;
}

export function createTimer<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<TimerContextKey, any> & TimerInput = Record<TimerContextKey, any> & TimerInput, TEvent extends { type: TimerEventName } = { type: TimerEventName }>(options: CreateTimerOptions<TSide, TContext, TEvent>): TimerMachine<TContext, TEvent>;
export function createTimer({ context = {} }: any = {}): any {
  context = { label: 'Untitled', seconds: 60, running: false, ...context };
  const listeners = new Set<(machine: any) => void>();
  const states: Record<string, any> = {
    idle: {
      start() {
        machine.context = { ...machine.context, running: true };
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

export type PageState = 'ready';
export type PageEventName = 'add' | 'named';
export type PageContextKey = 'timer';

export interface CreatePageOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<PageContextKey, any> = Record<PageContextKey, any>, TEvent extends { type: PageEventName } = { type: PageEventName }> {
  context?: Partial<TContext>;
}

export interface PageMachine<TContext extends Record<PageContextKey, any> = Record<PageContextKey, any>, TEvent extends { type: PageEventName } = { type: PageEventName }> {
  state: PageState;
  context: TContext;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: PageMachine<TContext, TEvent>) => void): () => void;
  start(): PageMachine<TContext, TEvent>;
  stop(): void;
}

export function createPage<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<PageContextKey, any> = Record<PageContextKey, any>, TEvent extends { type: PageEventName } = { type: PageEventName }>(options?: CreatePageOptions<TSide, TContext, TEvent>): PageMachine<TContext, TEvent>;
export function createPage({ context = {} }: any = {}): any {
  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  const states: Record<string, any> = {
    ready: {
      add() {
        machine.context.timer?.stop();
        machine.context = {
          ...machine.context,
          timer: createTimer({
            context: {
              owner: machine
            }
          }).start()
        };
      },
      named(event: any) {
        machine.context.timer?.stop();
        machine.context = {
          ...machine.context,
          timer: createTimer({
            context: {
              label: event.data,
              owner: machine
            }
          }).start()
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
      if(machine.context.timer) {
        machine.context.timer.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
