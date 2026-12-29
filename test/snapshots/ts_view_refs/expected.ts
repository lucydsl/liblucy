// Compiled from Lucy by lucyc.
// @ts-nocheck

import { focusEditor, scrollLog } from './host.js';

// Markup, parsed once into a fragment for the machines to clone.
function template(html: string) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

let lineView;

export type LineState = 'shown';
export type LineEventName = 'pick';
export interface LineInput {
  text: unknown;
}
export interface LineRefs {
  row: HTMLLIElement | null;
}

export interface CreateLineOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & LineInput = Record<string, any> & LineInput, TEvent extends { type: LineEventName } = { type: LineEventName }> {
  context: Partial<TContext> & LineInput;
  actions: {
    select: (context: TContext, event: Extract<TEvent, { type: 'pick' }>, refs: LineRefs) => void;
  };
}

export interface LineMachine<TContext extends Record<string, any> & LineInput = Record<string, any> & LineInput, TEvent extends { type: LineEventName } = { type: LineEventName }> {
  state: LineState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: LineMachine<TContext, TEvent>) => void): () => void;
  start(): LineMachine<TContext, TEvent>;
  stop(): void;
}

export interface LineServerMachine<TContext extends Record<string, any> & LineInput = Record<string, any> & LineInput, TEvent extends { type: LineEventName } = { type: LineEventName }> {
  state: LineState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: LineServerMachine<TContext, TEvent>) => void): () => void;
  start(): LineServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createLine<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & LineInput = Record<string, any> & LineInput, TEvent extends { type: LineEventName } = { type: LineEventName }>(options: CreateLineOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? LineServerMachine<TContext, TEvent> : LineMachine<TContext, TEvent>;
export function createLine({ actions, context = {} }: any = {}): any {
  lineView ??= template('<li><!></li>');
  const dom = lineView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const li = dom.firstChild;
  const textMarker = li.firstChild;
  li.addEventListener('click', data => machine.send({ type: 'pick', data }));
  textMarker.replaceWith(context.text ?? '');
  const refs: any = { row: li };

  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  const states: Record<string, any> = {
    shown: {
      pick(event: any) {
        actions.select(machine.context, event, refs);
      }
    }
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine: any = {
    state: 'shown',
    context,
    dom,
    nodes,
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

let consoleView;
let consoleWaitingStatusView;

export type ConsoleState = 'ready' | 'loading' | 'waiting';
export type ConsoleEventName = 'reset' | 'submit' | 'load';
export type ConsoleContextKey = 'text' | 'lines' | 'log';
export interface ConsoleRefs {
  editor: HTMLTextAreaElement | null;
  list: HTMLUListElement | null;
  diagram: SVGSVGElement | null;
  nodes: SVGElement | null;
  status: HTMLParagraphElement | null;
}

export interface CreateConsoleOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<ConsoleContextKey, any> = Record<ConsoleContextKey, any>, TEvent extends { type: ConsoleEventName } = { type: ConsoleEventName }> {
  context?: Partial<TContext>;
  actions: {
    selectLine: (context: any, event: any, refs: any) => void;
  };
  assigns: {
    readText: (context: TContext, event: Extract<TEvent, { type: 'submit' }>, refs: ConsoleRefs) => TContext['text'];
  };
  delays: {
    pause: (context: TContext, event: TEvent, refs: ConsoleRefs) => number;
  };
  guards: {
    hasText: (context: TContext, event: Extract<TEvent, { type: 'submit' }>, refs: ConsoleRefs) => boolean;
  };
  services: {
    load: (context: TContext, event: TEvent, refs: ConsoleRefs) => Promise<unknown>;
  };
}

export interface ConsoleMachine<TContext extends Record<ConsoleContextKey, any> = Record<ConsoleContextKey, any>, TEvent extends { type: ConsoleEventName } = { type: ConsoleEventName }> {
  state: ConsoleState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: ConsoleMachine<TContext, TEvent>) => void): () => void;
  start(): ConsoleMachine<TContext, TEvent>;
  stop(): void;
}

export interface ConsoleServerMachine<TContext extends Record<ConsoleContextKey, any> = Record<ConsoleContextKey, any>, TEvent extends { type: ConsoleEventName } = { type: ConsoleEventName }> {
  state: ConsoleState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: ConsoleServerMachine<TContext, TEvent>) => void): () => void;
  start(): ConsoleServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createConsole<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<ConsoleContextKey, any> = Record<ConsoleContextKey, any>, TEvent extends { type: ConsoleEventName } = { type: ConsoleEventName }>(options: CreateConsoleOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? ConsoleServerMachine<TContext, TEvent> : ConsoleMachine<TContext, TEvent>;
export function createConsole({ actions, assigns, context = {}, delays, guards, services }: any = {}): any {
  consoleView ??= template('<textarea></textarea><ul><!></ul><svg><g></g></svg><button>reset</button><!>');
  const dom = consoleView.cloneNode(true);
  const textarea = dom.firstChild;
  const ul = textarea.nextSibling;
  const svg = ul.nextSibling;
  const button = svg.nextSibling;
  const statusSlot = button.nextSibling;
  const linesEnd = ul.firstChild;
  const g = svg.firstChild;
  textarea.value = context.text ?? '';
  for(const actor of context.lines ?? []) {
    linesEnd.before(...actor.nodes);
  }
  button.addEventListener('click', data => machine.send({ type: 'reset', data }));
  const first = dom.firstChild;
  const last = dom.lastChild;
  let p;
  let waitingStatus;
  function makeWaitingStatus() {
    consoleWaitingStatusView ??= template('<p class="status">Loaded</p>');
    const part = consoleWaitingStatusView.cloneNode(true);
    p = part.firstChild;
    return [...part.childNodes];
  }
  const refs: any = { editor: textarea, list: ul, diagram: svg, nodes: g, status: null };

  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  let loadingPromise: any;
  let waitingTimer: ReturnType<typeof setTimeout> | undefined;
  const states: Record<string, any> = {
    ready: {
      reset(event: any) {
        focusEditor(machine.context, event, refs);
        machine.state = 'ready';
      },
      submit(event: any) {
        if(guards.hasText(machine.context, event, refs)) {
          {
            const context = { ...machine.context };
            context.text = assigns.readText(context, event, refs);
            context.lines = [
              ...(context.lines ?? []),
              createLine({
                context: {
                  text: context.text
                },
                actions: {
                  select: actions.selectLine
                }
              }).start()
            ];
            machine.context = context;
          }
          textarea.value = machine.context.text ?? '';
          linesEnd.before(...machine.context.lines.at(-1).nodes);
          machine.state = 'ready';
        }
      },
      load(event: any) {
        enterLoading(event);
      }
    },
    loading: {},
    waiting: {}
  };
  function enterLoading(event: any) {
    machine.state = 'loading';
    const promise = services.load(machine.context, event, refs);
    loadingPromise = promise;
    promise.then((data: any) => {
      if(loadingPromise !== promise) return;
      const event = { type: 'done', data };
      run(() => {
        machine.context = { ...machine.context, log: event.data };
        enterWaiting(event);
      });
    });
  }
  function enterWaiting(event: any) {
    machine.state = 'waiting';
    waitingStatus ??= makeWaitingStatus();
    statusSlot.before(...waitingStatus);
    refs.status = p;
    waitingTimer = setTimeout(() => {
      const event = { type: 'delay' };
      run(() => {
        exitWaiting();
        scrollLog(machine.context, event, refs);
        machine.state = 'ready';
      });
    }, delays.pause(machine.context, event, refs));
  }
  function exitWaiting() {
    clearTimeout(waitingTimer);
    refs.status = null;
    for(const node of waitingStatus) {
      node.remove();
    }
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
    dom,
    get nodes() {
      const found = [];
      for(let node = first; node; node = node.nextSibling) {
        found.push(node);
        if(node === last) {
          break;
        }
      }
      return found;
    },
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
      loadingPromise = undefined;
      clearTimeout(waitingTimer);
      for(const actor of machine.context.lines ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
