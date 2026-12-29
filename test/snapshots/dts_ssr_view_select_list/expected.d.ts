export type ExampleOptionState = 'shown';
export interface ExampleOptionInput {
  value: unknown;
  title: unknown;
}

export interface CreateExampleOptionOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & ExampleOptionInput = Record<string, any> & ExampleOptionInput, TEvent extends { type: string } = { type: string }> {
  context: Partial<TContext> & ExampleOptionInput;
}

export interface ExampleOptionMachine<TContext extends Record<string, any> & ExampleOptionInput = Record<string, any> & ExampleOptionInput, TEvent extends { type: string } = { type: string }> {
  state: ExampleOptionState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: ExampleOptionMachine<TContext, TEvent>) => void): () => void;
  start(): ExampleOptionMachine<TContext, TEvent>;
  stop(): void;
}

export interface ExampleOptionServerMachine<TContext extends Record<string, any> & ExampleOptionInput = Record<string, any> & ExampleOptionInput, TEvent extends { type: string } = { type: string }> {
  state: ExampleOptionState;
  context: TContext;
  render(selected?: unknown): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: ExampleOptionServerMachine<TContext, TEvent>) => void): () => void;
  start(): ExampleOptionServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createExampleOption<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & ExampleOptionInput = Record<string, any> & ExampleOptionInput, TEvent extends { type: string } = { type: string }>(options: CreateExampleOptionOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? ExampleOptionServerMachine<TContext, TEvent> : ExampleOptionMachine<TContext, TEvent>;

export type PickerState = 'ready';
export type PickerEventName = 'choose' | 'swap';
export type PickerContextKey = 'examples' | 'example';
export interface PickerInput {
  example: unknown;
}

export interface CreatePickerOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<PickerContextKey, any> & PickerInput = Record<PickerContextKey, any> & PickerInput, TEvent extends { type: PickerEventName } = { type: PickerEventName }> {
  context: Partial<TContext> & PickerInput;
}

export interface PickerMachine<TContext extends Record<PickerContextKey, any> & PickerInput = Record<PickerContextKey, any> & PickerInput, TEvent extends { type: PickerEventName } = { type: PickerEventName }> {
  state: PickerState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: PickerMachine<TContext, TEvent>) => void): () => void;
  start(): PickerMachine<TContext, TEvent>;
  stop(): void;
}

export interface PickerServerMachine<TContext extends Record<PickerContextKey, any> & PickerInput = Record<PickerContextKey, any> & PickerInput, TEvent extends { type: PickerEventName } = { type: PickerEventName }> {
  state: PickerState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: PickerServerMachine<TContext, TEvent>) => void): () => void;
  start(): PickerServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createPicker<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<PickerContextKey, any> & PickerInput = Record<PickerContextKey, any> & PickerInput, TEvent extends { type: PickerEventName } = { type: PickerEventName }>(options: CreatePickerOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? PickerServerMachine<TContext, TEvent> : PickerMachine<TContext, TEvent>;
