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
