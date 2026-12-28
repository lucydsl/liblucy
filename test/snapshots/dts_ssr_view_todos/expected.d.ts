export type TodoItemState = 'active' | 'removed';
export type TodoItemEventName = 'toggle' | 'remove';
export type TodoItemContextKey = 'done';
export interface TodoItemInput {
  title: unknown;
  list: unknown;
}

export interface CreateTodoItemOptions<TContext extends Record<TodoItemContextKey, any> & TodoItemInput = Record<TodoItemContextKey, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }> {
  context: Partial<TContext> & TodoItemInput;
}

export interface TodoItemMachine<TContext extends Record<TodoItemContextKey, any> & TodoItemInput = Record<TodoItemContextKey, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }> {
  state: TodoItemState;
  context: TContext;
  render(): string;
  done: boolean;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TodoItemMachine<TContext, TEvent>) => void): () => void;
  start(): TodoItemMachine<TContext, TEvent>;
  stop(): void;
}

export type TodoItemServerMachine<TContext extends Record<TodoItemContextKey, any> & TodoItemInput = Record<TodoItemContextKey, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }> = TodoItemMachine<TContext, TEvent>;

export function createTodoItem<TContext extends Record<TodoItemContextKey, any> & TodoItemInput = Record<TodoItemContextKey, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }>(options: CreateTodoItemOptions<TContext, TEvent>): TodoItemMachine<TContext, TEvent>;

export type TodoListState = 'ready';
export type TodoListEventName = 'add' | 'removedTodo';
export type TodoListContextKey = 'todos';

export interface CreateTodoListOptions<TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }> {
  context?: Partial<TContext>;
}

export interface TodoListMachine<TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }> {
  state: TodoListState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TodoListMachine<TContext, TEvent>) => void): () => void;
  start(): TodoListMachine<TContext, TEvent>;
  stop(): void;
}

export type TodoListServerMachine<TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }> = TodoListMachine<TContext, TEvent>;

export function createTodoList<TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }>(options?: CreateTodoListOptions<TContext, TEvent>): TodoListMachine<TContext, TEvent>;
