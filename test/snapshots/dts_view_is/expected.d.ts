export type TabsState = 'lucy' | 'js' | 'more.a' | 'more.b';
export type TabsEventName = 'pick';

export interface CreateTabsOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> = Record<string, any>, TEvent extends { type: TabsEventName } = { type: TabsEventName }> {
  context?: Partial<TContext>;
}

export interface TabsMachine<TContext extends Record<string, any> = Record<string, any>, TEvent extends { type: TabsEventName } = { type: TabsEventName }> {
  state: TabsState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TabsMachine<TContext, TEvent>) => void): () => void;
  start(): TabsMachine<TContext, TEvent>;
  stop(): void;
}

export interface TabsServerMachine<TContext extends Record<string, any> = Record<string, any>, TEvent extends { type: TabsEventName } = { type: TabsEventName }> {
  state: TabsState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: TabsServerMachine<TContext, TEvent>) => void): () => void;
  start(): TabsServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createTabs<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<string, any> = Record<string, any>, TEvent extends { type: TabsEventName } = { type: TabsEventName }>(options?: CreateTabsOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? TabsServerMachine<TContext, TEvent> : TabsMachine<TContext, TEvent>;

export type PageState = 'idle' | 'busy';
export type PageEventName = 'go' | 'drop' | 'back';
export type PageContextKey = 'tabs';

export interface CreatePageOptions<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<PageContextKey, any> = Record<PageContextKey, any>, TEvent extends { type: PageEventName } = { type: PageEventName }> {
  context?: Partial<TContext>;
}

export interface PageMachine<TContext extends Record<PageContextKey, any> = Record<PageContextKey, any>, TEvent extends { type: PageEventName } = { type: PageEventName }> {
  state: PageState;
  context: TContext;
  dom: DocumentFragment;
  nodes: ChildNode[];
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: PageMachine<TContext, TEvent>) => void): () => void;
  start(): PageMachine<TContext, TEvent>;
  stop(): void;
}

export interface PageServerMachine<TContext extends Record<PageContextKey, any> = Record<PageContextKey, any>, TEvent extends { type: PageEventName } = { type: PageEventName }> {
  state: PageState;
  context: TContext;
  render(): string;
  send(event: TEvent | TEvent['type']): void;
  subscribe(listener: (machine: PageServerMachine<TContext, TEvent>) => void): () => void;
  start(): PageServerMachine<TContext, TEvent>;
  stop(): void;
}

export function createPage<TSide extends 'dom' | 'ssr' = 'dom', TContext extends Record<PageContextKey, any> = Record<PageContextKey, any>, TEvent extends { type: PageEventName } = { type: PageEventName }>(options?: CreatePageOptions<TSide, TContext, TEvent>): TSide extends 'ssr' ? PageServerMachine<TContext, TEvent> : PageMachine<TContext, TEvent>;
