// Compiled from Lucy by lucyc.
// @ts-nocheck

// Markup, parsed once into a fragment for the machines to clone.
function template(html: string) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

// An attribute bound to a key: there for true and other values, as
// written, and gone for false, null and undefined. aria- and data-
// attributes are strings, so true and false are written as words.
function attr(element: Element, name: string, value: unknown) {
  if(typeof value === 'boolean' && /^(aria|data)-/.test(name)) {
    value = String(value);
  }
  if(value == null || value === false) {
    element.removeAttribute(name);
  } else {
    element.setAttribute(name, value === true ? '' : String(value));
  }
}

let tabsView;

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
export function createTabs({ context = {} }: any = {}): any {
  tabsView ??= template('<button>Lucy</button><button>JS</button>');
  const dom = tabsView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const button = dom.firstChild;
  const button2 = button.nextSibling;
  attr(button, 'aria-selected', true);
  button.addEventListener('click', data => machine.send({ type: 'pick', data }));
  attr(button2, 'aria-selected', false);
  attr(button2, 'data-more', false);
  // What shows the machine's state, set again whenever it changes.
  function showState() {
    attr(button, 'aria-selected', machine.state === 'lucy');
    attr(button2, 'aria-selected', machine.state === 'js');
    attr(button2, 'data-more', (machine.state === 'more' || machine.state.startsWith('more.')));
  }

  const listeners = new Set<(machine: any) => void>();
  const states: Record<string, any> = {
    lucy: {
      pick() {
        machine.state = 'js';
        showState();
      }
    },
    js: {
      pick() {
        machine.state = 'lucy';
        showState();
      }
    },
    'more.a': {},
    'more.b': {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine: any = {
    state: 'lucy',
    context,
    dom,
    nodes,
    send(event: any) {
      if(typeof event === 'string') {
        event = { type: event };
      }
      const handler = states[machine.state][event.type];
      if(handler) {
        handler(event);
        notify();
      }
    },
    subscribe(listener: any) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      notify();
      return machine;
    },
    stop() {
      listeners.clear();
    }
  };
  return machine;
}

let pageView;
let pageBusyStatusView;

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
export function createPage({ context = {} }: any = {}): any {
  pageView ??= template('<!><!><pre data-open="true" data-shut="false">lucy</pre><span><!></span><div><!></div>');
  const dom = pageView.cloneNode(true);
  const first = dom.firstChild;
  const tabsEnd = first.nextSibling;
  const pre = tabsEnd.nextSibling;
  const span = pre.nextSibling;
  const div = span.nextSibling;
  const isMarker = span.firstChild;
  const statusSlot = div.firstChild;
  let tabsShown = context.tabs;
  if(tabsShown) {
    tabsEnd.before(...tabsShown.nodes);
  }
  attr(pre, 'hidden', context.tabs?.state !== 'lucy');
  const isText = document.createTextNode('false');
  isMarker.replaceWith(isText);
  const last = dom.lastChild;
  let p;
  let isText2;
  let busyStatus;
  function makeBusyStatus() {
    pageBusyStatusView ??= template('<p><!></p>');
    const part = pageBusyStatusView.cloneNode(true);
    p = part.firstChild;
    const isMarker2 = p.firstChild;
    attr(p, 'hidden', machine.state !== 'busy');
    attr(p, 'data-tab', (machine.context.tabs?.state === 'more' || !!machine.context.tabs?.state?.startsWith('more.')));
    isText2 = document.createTextNode(String(machine.context.tabs?.state === 'more.b'));
    isMarker2.replaceWith(isText2);
    return [...part.childNodes];
  }
  // What shows the machine's state, set again whenever it changes.
  function showState() {
    isText.data = String(machine.state !== 'idle');
    if(p) {
      attr(p, 'hidden', machine.state !== 'busy');
    }
  }
  // What shows the state of the machine kept in tabs, set again when it changes.
  let tabsState: any = context.tabs?.state;
  let tabsUnsubscribe: any = context.tabs?.subscribe(showTabsState);
  function showTabsState() {
    const state = machine.context.tabs?.state;
    if(state === tabsState) {
      return;
    }
    tabsState = state;
    attr(pre, 'hidden', state !== 'lucy');
    if(isText2) {
      isText2.data = String(state === 'more.b');
    }
    if(p) {
      attr(p, 'data-tab', (state === 'more' || !!state?.startsWith('more.')));
    }
  }

  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  const states: Record<string, any> = {
    idle: {
      go() {
        if(machine.context.tabs?.state === 'js') {
          enterBusy();
        }
      },
      drop() {
        machine.context.tabs?.stop();
        machine.context = { ...machine.context, tabs: null };
        for(const node of tabsShown?.nodes ?? []) {
          node.remove();
        }
        tabsShown = machine.context.tabs;
        if(tabsShown) {
          tabsEnd.before(...tabsShown.nodes);
        }
        tabsUnsubscribe?.();
        tabsUnsubscribe = machine.context.tabs?.subscribe(showTabsState);
        showTabsState();
      }
    },
    busy: {
      back() {
        exitBusy();
        enterIdle();
      }
    }
  };
  function enterIdle() {
    machine.state = 'idle';
    showState();
    machine.context.tabs?.stop();
    machine.context = { ...machine.context, tabs: createTabs().start() };
    for(const node of tabsShown?.nodes ?? []) {
      node.remove();
    }
    tabsShown = machine.context.tabs;
    if(tabsShown) {
      tabsEnd.before(...tabsShown.nodes);
    }
    tabsUnsubscribe?.();
    tabsUnsubscribe = machine.context.tabs?.subscribe(showTabsState);
    showTabsState();
  }
  function enterBusy() {
    machine.state = 'busy';
    showState();
    busyStatus ??= makeBusyStatus();
    statusSlot.before(...busyStatus);
  }
  function exitBusy() {
    for(const node of busyStatus) {
      node.remove();
    }
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  function run(step: () => void) {
    showTabsState();
    busy = true;
    try {
      step();
      notify();
      busy = false;
      if(queue.length) {
        machine.send(queue.shift());
      }
    } finally {
      queue.length = 0;
      busy = false;
    }
  }
  const machine: any = {
    state: 'idle',
    context,
    dom,
    get nodes() {
      const found = [];
      for(let node = first; node; node = node.nextSibling) {
        found.push(node);
        if(node === last) {
          break;
        }
      }
      return found;
    },
    send(event: any) {
      if(typeof event === 'string') {
        event = { type: event };
      }
      if(busy) {
        queue.push(event);
        return;
      }
      busy = true;
      try {
        do {
          showTabsState();
          const handler = states[machine.state][event.type];
          if(handler) {
            handler(event);
            notify();
          }
        } while((event = queue.shift()));
      } finally {
        queue.length = 0;
        busy = false;
      }
    },
    subscribe(listener: any) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      run(enterIdle);
      return machine;
    },
    stop() {
      if(machine.context.tabs) {
        machine.context.tabs.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
