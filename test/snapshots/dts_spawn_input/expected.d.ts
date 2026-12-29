import type { Storage } from './types';

export type TodoItemState = 'active' | 'removed';
export type TodoItemEventName = 'remove';
export interface TodoItemInput {
  title: string;
  storage: Storage;
  id: unknown;
}

export interface CreateTodoItemOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & TodoItemInput = Record<string, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }> {
  context: Partial<TContext> & TodoItemInput;
  parent?: { send(event: { type: 'removedTodo'; data?: unknown }): void };
}

export interface TodoItemMachine<TContext extends Record<string, any> & TodoItemInput = Record<string, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }> {
  state: TodoItemState;
  context: TContext;
  done: boolean;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TodoItemMachine<TContext, TEvent>) => void): () => void;
  start(): TodoItemMachine<TContext, TEvent>;
  stop(): void;
}

export function createTodoItem<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & TodoItemInput = Record<string, any> & TodoItemInput, TEvent extends { type: TodoItemEventName } = { type: TodoItemEventName }>(options: CreateTodoItemOptions<TSide, TContext, TEvent>): TodoItemMachine<TContext, TEvent>;

export type TodoListState = 'ready';
export type TodoListEventName = 'add' | 'draft' | 'removedTodo';
export type TodoListContextKey = 'todo' | 'draft';

export interface CreateTodoListOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }> {
  context?: Partial<TContext>;
  assigns: {
    draftTitle: (context: TContext, event: Extract<TEvent, { type: 'draft' }>) => unknown;
  };
}

export interface TodoListMachine<TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }> {
  state: TodoListState;
  context: TContext;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TodoListMachine<TContext, TEvent>) => void): () => void;
  start(): TodoListMachine<TContext, TEvent>;
  stop(): void;
}

export function createTodoList<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<TodoListContextKey, any> = Record<TodoListContextKey, any>, TEvent extends { type: TodoListEventName } = { type: TodoListEventName }>(options: CreateTodoListOptions<TSide, TContext, TEvent>): TodoListMachine<TContext, TEvent>;
