// Compiled from Lucy by lucyc.
// @ts-nocheck

// Markup, parsed once into a fragment for the machines to clone.
function template(html: string) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

let runnerView;

export type RunnerState = 'running' | 'finished';
export type RunnerEventName = 'finish';
export interface RunnerInput {
  label: unknown;
}

export interface CreateRunnerOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & RunnerInput = Record<string, any> & RunnerInput, TEvent extends { type: RunnerEventName } = { type: RunnerEventName }> {
  context: Partial<TContext> & RunnerInput;
}

export interface RunnerMachine<TContext extends Record<string, any> & RunnerInput = Record<string, any> & RunnerInput, TEvent extends { type: RunnerEventName } = { type: RunnerEventName }> {
  state: RunnerState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: RunnerMachine<TContext, TEvent>) => void): () => void;
  start(): RunnerMachine<TContext, TEvent>;
  stop(): void;
}

export interface RunnerServerMachine<TContext extends Record<string, any> & RunnerInput = Record<string, any> & RunnerInput, TEvent extends { type: RunnerEventName } = { type: RunnerEventName }> {
  state: RunnerState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: RunnerServerMachine<TContext, TEvent>) => void): () => void;
  start(): RunnerServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createRunner<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & RunnerInput = Record<string, any> & RunnerInput, TEvent extends { type: RunnerEventName } = { type: RunnerEventName }>(options: CreateRunnerOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? RunnerServerMachine<TContext, TEvent> : RunnerMachine<TContext, TEvent>;
export function createRunner({ context = {} }: any = {}): any {
  runnerView ??= template('<p class="runner"><!> <button>Finish</button></p>');
  const dom = runnerView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const p = dom.firstChild;
  const labelMarker = p.firstChild;
  const button = labelMarker.nextSibling.nextSibling;
  labelMarker.replaceWith(context.label ?? '');
  button.addEventListener('click', data => machine.send({ type: 'finish', data }));

  const listeners = new Set<(machine: any) => void>();
  const states: Record<string, any> = {
    running: {
      finish() {
        machine.state = 'finished';
      }
    },
    finished: {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine: any = {
    state: 'running',
    context,
    dom,
    nodes,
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

let consoleView;

export type ConsoleState = 'idle' | 'running';
export type ConsoleEventName = 'run' | 'exit' | 'forget';
export type ConsoleContextKey = 'link';

export interface CreateConsoleOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<ConsoleContextKey, any> = Record<ConsoleContextKey, any>, TEvent extends { type: ConsoleEventName } = { type: ConsoleEventName }> {
  context?: Partial<TContext>;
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

export function createConsole<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<ConsoleContextKey, any> = Record<ConsoleContextKey, any>, TEvent extends { type: ConsoleEventName } = { type: ConsoleEventName }>(options?: CreateConsoleOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? ConsoleServerMachine<TContext, TEvent> : ConsoleMachine<TContext, TEvent>;
export function createConsole({ context = {} }: any = {}): any {
  consoleView ??= template('<section><h2>Console</h2><!><footer>end</footer></section>');
  const dom = consoleView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const section = dom.firstChild;
  const linkEnd = section.firstChild.nextSibling;
  let linkShown = context.link;
  if(linkShown) {
    linkEnd.before(...linkShown.nodes);
  }

  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  const states: Record<string, any> = {
    idle: {
      run(event: any) {
        machine.context.link?.stop();
        machine.context = {
          ...machine.context,
          link: createRunner({
            context: {
              label: event.data
            }
          }).start()
        };
        for(const node of linkShown?.nodes ?? []) {
          node.remove();
        }
        linkShown = machine.context.link;
        if(linkShown) {
          linkEnd.before(...linkShown.nodes);
        }
        machine.state = 'running';
      }
    },
    running: {
      run(event: any) {
        machine.context.link?.stop();
        machine.context = {
          ...machine.context,
          link: createRunner({
            context: {
              label: event.data
            }
          }).start()
        };
        for(const node of linkShown?.nodes ?? []) {
          node.remove();
        }
        linkShown = machine.context.link;
        if(linkShown) {
          linkEnd.before(...linkShown.nodes);
        }
      },
      exit() {
        machine.context.link?.stop();
        machine.context = { ...machine.context, link: null };
        for(const node of linkShown?.nodes ?? []) {
          node.remove();
        }
        linkShown = machine.context.link;
        if(linkShown) {
          linkEnd.before(...linkShown.nodes);
        }
        machine.state = 'idle';
      },
      forget() {
        machine.context = { ...machine.context, link: null };
        for(const node of linkShown?.nodes ?? []) {
          node.remove();
        }
        linkShown = machine.context.link;
        if(linkShown) {
          linkEnd.before(...linkShown.nodes);
        }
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
      if(machine.context.link) {
        machine.context.link.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
