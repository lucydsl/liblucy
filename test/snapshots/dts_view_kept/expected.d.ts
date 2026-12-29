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
