export type RunnerState = 'on';

export interface CreateRunnerOptions<TContext extends Record<string, any> = Record<string, any>, TEvent extends { type: string } = { type: string }> {
  context?: Partial<TContext>;
}

export interface RunnerMachine<TContext extends Record<string, any> = Record<string, any>, TEvent extends { type: string } = { type: string }> {
  state: RunnerState;
  context: TContext;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: RunnerMachine<TContext, TEvent>) => void): () => void;
  start(): RunnerMachine<TContext, TEvent>;
  stop(): void;
}

export function createRunner<TContext extends Record<string, any> = Record<string, any>, TEvent extends { type: string } = { type: string }>(options?: CreateRunnerOptions<TContext, TEvent>): RunnerMachine<TContext, TEvent>;

export type ConsoleState = 'running' | 'idle' | 'stop';
export type ConsoleEventName = 'exit' | 'again' | 'halt';
export type ConsoleContextKey = 'link' | 'external';

export interface CreateConsoleOptions<TContext extends Record<ConsoleContextKey, any> = Record<ConsoleContextKey, any>, TEvent extends { type: ConsoleEventName } = { type: ConsoleEventName }> {
  context?: Partial<TContext>;
}

export interface ConsoleMachine<TContext extends Record<ConsoleContextKey, any> = Record<ConsoleContextKey, any>, TEvent extends { type: ConsoleEventName } = { type: ConsoleEventName }> {
  state: ConsoleState;
  context: TContext;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: ConsoleMachine<TContext, TEvent>) => void): () => void;
  start(): ConsoleMachine<TContext, TEvent>;
  stop(): void;
}

export function createConsole<TContext extends Record<ConsoleContextKey, any> = Record<ConsoleContextKey, any>, TEvent extends { type: ConsoleEventName } = { type: ConsoleEventName }>(options?: CreateConsoleOptions<TContext, TEvent>): ConsoleMachine<TContext, TEvent>;
