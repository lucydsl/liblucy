export type ChoiceState = 'shown';
export interface ChoiceInput {
  label: unknown;
}

export interface CreateChoiceOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & ChoiceInput = Record<string, any> & ChoiceInput, TEvent extends { type: string } = { type: string }> {
  context: Partial<TContext> & ChoiceInput;
}

export interface ChoiceMachine<TContext extends Record<string, any> & ChoiceInput = Record<string, any> & ChoiceInput, TEvent extends { type: string } = { type: string }> {
  state: ChoiceState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: ChoiceMachine<TContext, TEvent>) => void): () => void;
  start(): ChoiceMachine<TContext, TEvent>;
  stop(): void;
}

export interface ChoiceServerMachine<TContext extends Record<string, any> & ChoiceInput = Record<string, any> & ChoiceInput, TEvent extends { type: string } = { type: string }> {
  state: ChoiceState;
  context: TContext;
  render(selected?: unknown): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: ChoiceServerMachine<TContext, TEvent>) => void): () => void;
  start(): ChoiceServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createChoice<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & ChoiceInput = Record<string, any> & ChoiceInput, TEvent extends { type: string } = { type: string }>(options: CreateChoiceOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? ChoiceServerMachine<TContext, TEvent> : ChoiceMachine<TContext, TEvent>;

export type CardState = 'shown' | 'editing';
export type CardEventName = 'focus' | 'blur' | 'rename' | 'add' | 'done';
export type CardContextKey = 'focus' | 'status' | 'user' | 'choices';
export interface CardInput {
  status?: string;
}

export interface CreateCardOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<CardContextKey, any> & CardInput = Record<CardContextKey, any> & CardInput, TEvent extends { type: CardEventName } = { type: CardEventName }> {
  context?: Partial<TContext> & CardInput;
}

export interface CardMachine<TContext extends Record<CardContextKey, any> & CardInput = Record<CardContextKey, any> & CardInput, TEvent extends { type: CardEventName } = { type: CardEventName }> {
  state: CardState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: CardMachine<TContext, TEvent>) => void): () => void;
  start(): CardMachine<TContext, TEvent>;
  stop(): void;
}

export interface CardServerMachine<TContext extends Record<CardContextKey, any> & CardInput = Record<CardContextKey, any> & CardInput, TEvent extends { type: CardEventName } = { type: CardEventName }> {
  state: CardState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: CardServerMachine<TContext, TEvent>) => void): () => void;
  start(): CardServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createCard<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<CardContextKey, any> & CardInput = Record<CardContextKey, any> & CardInput, TEvent extends { type: CardEventName } = { type: CardEventName }>(options?: CreateCardOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? CardServerMachine<TContext, TEvent> : CardMachine<TContext, TEvent>;
