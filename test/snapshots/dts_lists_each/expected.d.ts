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
