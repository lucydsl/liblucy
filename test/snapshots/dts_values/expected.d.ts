import type { User } from './types';

export type SessionState = 'idle' | 'active';
export interface SessionEvents {
  login: { type: 'login'; data: User };
  finish: { type: 'finish' };
}
export type SessionEventName = keyof SessionEvents;
export type SessionEvent = SessionEvents[SessionEventName];
export type SessionContextKey = 'user' | 'name' | 'done';
export interface SessionEventData {
  user: User;
}

export interface CreateSessionOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<SessionContextKey, any> = Record<SessionContextKey, any>> {
  context?: { [K in keyof TContext]?: K extends keyof SessionEventData ? (SessionEventData[K] extends TContext[K] ? TContext[K] : TContext[K] extends SessionEventData[K] ? never : SessionEventData[K]) : TContext[K] };
}

export interface SessionMachine<TContext extends Record<SessionContextKey, any> = Record<SessionContextKey, any>> {
  state: SessionState;
  context: TContext;
  send(event: SessionEvent | 'finish'): void;
  subscribe(listener: (machine: SessionMachine<TContext>) => void): () => void;
  start(): SessionMachine<TContext>;
  stop(): void;
}

export function createSession<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<SessionContextKey, any> = Record<SessionContextKey, any>>(options?: CreateSessionOptions<TSide, TContext>): SessionMachine<TContext>;

export type SettingsState = 'shown';
export interface SettingsInput {
  theme?: string;
  size?: number;
}

export interface CreateSettingsOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & SettingsInput = Record<string, any> & SettingsInput, TEvent extends { type: string } = { type: string }> {
  context?: Partial<TContext> & SettingsInput;
}

export interface SettingsMachine<TContext extends Record<string, any> & SettingsInput = Record<string, any> & SettingsInput, TEvent extends { type: string } = { type: string }> {
  state: SettingsState;
  context: TContext;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: SettingsMachine<TContext, TEvent>) => void): () => void;
  start(): SettingsMachine<TContext, TEvent>;
  stop(): void;
}

export function createSettings<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> & SettingsInput = Record<string, any> & SettingsInput, TEvent extends { type: string } = { type: string }>(options?: CreateSettingsOptions<TSide, TContext, TEvent>): SettingsMachine<TContext, TEvent>;
