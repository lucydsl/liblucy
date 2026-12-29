// Compiled from Lucy by lucyc.
// @ts-nocheck

import { highlight } from './host.js';

// Markup, parsed once into a fragment for the machines to clone.
function template(html: string) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

// An element's content, from a key it shows with set:html: a string as
// HTML, a node as it is, and nothing for null and undefined.
function html(element: Element, value: any) {
  if(value == null) {
    element.replaceChildren();
  } else if(typeof value.nodeType === 'number') {
    element.replaceChildren(value);
  } else {
    element.innerHTML = value;
  }
}

let cellView;
let cellRunningResultView;

export type CellState = 'editing' | 'running';
export type CellEventName = 'edit' | 'run' | 'done';
export type CellContextKey = 'code' | 'output';
export interface CellInput {
  source: unknown;
}

export interface CreateCellOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<CellContextKey, any> & CellInput = Record<CellContextKey, any> & CellInput, TEvent extends { type: CellEventName } = { type: CellEventName }> {
  context: Partial<TContext> & CellInput;
}

export interface CellMachine<TContext extends Record<CellContextKey, any> & CellInput = Record<CellContextKey, any> & CellInput, TEvent extends { type: CellEventName } = { type: CellEventName }> {
  state: CellState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: CellMachine<TContext, TEvent>) => void): () => void;
  start(): CellMachine<TContext, TEvent>;
  stop(): void;
}

export interface CellServerMachine<TContext extends Record<CellContextKey, any> & CellInput = Record<CellContextKey, any> & CellInput, TEvent extends { type: CellEventName } = { type: CellEventName }> {
  state: CellState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: CellServerMachine<TContext, TEvent>) => void): () => void;
  start(): CellServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createCell<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<CellContextKey, any> & CellInput = Record<CellContextKey, any> & CellInput, TEvent extends { type: CellEventName } = { type: CellEventName }>(options: CreateCellOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? CellServerMachine<TContext, TEvent> : CellMachine<TContext, TEvent>;
export function createCell({ context = {} }: any = {}): any {
  cellView ??= template('<pre class="code"></pre><p class="note"></p><svg><use xlink:href="#icon"></use></svg><!>');
  const dom = cellView.cloneNode(true);
  const pre = dom.firstChild;
  const p = pre.nextSibling;
  const resultSlot = p.nextSibling.nextSibling;
  html(pre, context.code);
  html(p, context.source);
  const first = dom.firstChild;
  const last = dom.lastChild;
  let div;
  let runningResult;
  function makeRunningResult() {
    cellRunningResultView ??= template('<div class="output"></div>');
    const part = cellRunningResultView.cloneNode(true);
    div = part.firstChild;
    html(div, machine.context.output?.html);
    return [...part.childNodes];
  }

  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  const states: Record<string, any> = {
    editing: {
      edit(event: any) {
        machine.context = { ...machine.context, code: highlight(machine.context, event) };
        html(pre, machine.context.code);
        machine.state = 'editing';
      },
      run() {
        enterRunning();
      }
    },
    running: {
      done(event: any) {
        exitRunning();
        machine.context = { ...machine.context, output: event.data };
        if(div) {
          html(div, machine.context.output?.html);
        }
        machine.state = 'editing';
      }
    }
  };
  function enterRunning() {
    machine.state = 'running';
    runningResult ??= makeRunningResult();
    resultSlot.before(...runningResult);
  }
  function exitRunning() {
    for(const node of runningResult) {
      node.remove();
    }
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine: any = {
    state: 'editing',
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
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
