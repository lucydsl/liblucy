export type TodoItemState = 'active' | 'removed';
export type TodoItemEventName = 'toggle' | 'remove';
export type TodoItemContextKey = 'done';
export interface TodoItemInput {
  title: unknown;
  list: unknown;
}

export interface CreateTodoItemOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<TodoItemContextKey, any> & TodoItemInput = Record<TodoItemContextKey, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }> {
  context: Partial<TContext> & TodoItemInput;
}

export interface TodoItemMachine<TContext extends Record<TodoItemContextKey, any> & TodoItemInput = Record<TodoItemContextKey, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }> {
  state: TodoItemState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  done: boolean;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TodoItemMachine<TContext, TEvent>) => void): () => void;
  start(): TodoItemMachine<TContext, TEvent>;
  stop(): void;
}

export interface TodoItemServerMachine<TContext extends Record<TodoItemContextKey, any> & TodoItemInput = Record<TodoItemContextKey, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }> {
  state: TodoItemState;
  context: TContext;
  render(): string;
  done: boolean;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TodoItemServerMachine<TContext, TEvent>) => void): () => void;
  start(): TodoItemServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createTodoItem<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<TodoItemContextKey, any> & TodoItemInput = Record<TodoItemContextKey, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }>(options: CreateTodoItemOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? TodoItemServerMachine<TContext, TEvent> : TodoItemMachine<TContext, TEvent>;

export type TodoListState = 'ready';
export type TodoListEventName = 'add' | 'removedTodo';
export type TodoListContextKey = 'todos';

export type CreateTodoListOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }> = {
  context?: Partial<TContext>;
} & (TSide extends 'ssr' ? unknown : { hydrate: ParentNode });

export interface TodoListMachine<TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }> {
  state: TodoListState;
  context: TContext;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TodoListMachine<TContext, TEvent>) => void): () => void;
  start(): TodoListMachine<TContext, TEvent>;
  stop(): void;
}

export interface TodoListServerMachine<TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }> {
  state: TodoListState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TodoListServerMachine<TContext, TEvent>) => void): () => void;
  start(): TodoListServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createTodoList<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }>(...options: TSide extends 'ssr' ? [options?: CreateTodoListOptions<TSide, TContext, TEvent>] : [options: CreateTodoListOptions<TSide, TContext, TEvent>]): TSide extends 'ssr' ? TodoListServerMachine<TContext, TEvent> : TodoListMachine<TContext, TEvent>;
