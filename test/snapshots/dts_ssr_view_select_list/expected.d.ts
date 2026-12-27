export type ExampleOptionState = 'shown';
export interface ExampleOptionInput {
  value: unknown;
  title: unknown;
}

export interface CreateExampleOptionOptions<TContext extends Record<string, any> & ExampleOptionInput, TEvent extends { type: string }> {
  context: TContext;
}

export interface ExampleOptionMachine<TContext extends Record<string, any> & ExampleOptionInput, TEvent extends { type: string }> {
  state: ExampleOptionState;
  context: TContext;
  render(selected?: unknown): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: ExampleOptionMachine<TContext, TEvent>) => void): () => void;
  start(): ExampleOptionMachine<TContext, TEvent>;
  stop(): void;
}

export function createExampleOption<TContext extends Record<string, any> & ExampleOptionInput = Record<string, any> & ExampleOptionInput, TEvent extends { type: string } = { type: string }>(options: CreateExampleOptionOptions<TContext, TEvent>): ExampleOptionMachine<TContext, TEvent>;

export type PickerState = 'ready';
export type PickerEventName = 'choose' | 'swap';
export type PickerContextKey = 'examples' | 'example';
export interface PickerInput {
  example: unknown;
}

export interface CreatePickerOptions<TContext extends Record<PickerContextKey, any> & PickerInput, TEvent extends { type: PickerEventName }> {
  context: TContext;
}

export interface PickerMachine<TContext extends Record<PickerContextKey, any> & PickerInput, TEvent extends { type: PickerEventName }> {
  state: PickerState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: PickerMachine<TContext, TEvent>) => void): () => void;
  start(): PickerMachine<TContext, TEvent>;
  stop(): void;
}

export function createPicker<TContext extends Record<PickerContextKey, any> & PickerInput = Record<PickerContextKey, any> & PickerInput, TEvent extends { type: PickerEventName } = { type: PickerEventName }>(options: CreatePickerOptions<TContext, TEvent>): PickerMachine<TContext, TEvent>;
