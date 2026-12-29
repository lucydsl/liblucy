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
