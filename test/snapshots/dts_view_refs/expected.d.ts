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
