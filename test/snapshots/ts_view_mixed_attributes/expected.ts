// Compiled from Lucy by lucyc.
// @ts-nocheck

// Markup, parsed once into a fragment for the machines to clone.
function template(html: string) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

let choiceView;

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
export function createChoice({ context = {} }: any = {}): any {
  choiceView ??= template('<option><!></option>');
  const dom = choiceView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const option = dom.firstChild;
  const labelMarker = option.firstChild;
  option.value = `opt-${context.label ?? ''}`;
  labelMarker.replaceWith(context.label ?? '');

  const listeners = new Set<(machine: any) => void>();
  const states: Record<string, any> = {
    shown: {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine: any = {
    state: 'shown',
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

let cardView;
let cardEditingEditView;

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
export function createCard({ context = {} }: any = {}): any {
  context = { status: 'idle', ...context };
  cardView ??= template('<div title="{x} ©"><a><!></a><input><select><!></select><span class="fixed x 7"><!></span></div>');
  const dom = cardView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const div = dom.firstChild;
  const a = div.firstChild;
  const input = a.nextSibling;
  const select = input.nextSibling;
  const span = select.nextSibling;
  const userMarker = a.firstChild;
  const choicesEnd = select.firstChild;
  const editSlot = span.firstChild;
  div.setAttribute('class', `card card--${context.status ?? ''} ${context.focus ?? ''}`);
  div.setAttribute('data-note', `say "hi" & ${context.user?.name ?? ''}`);
  a.setAttribute('href', `/u/${context.user?.id ?? ''}?tab=${context.status ?? ''}&page=2`);
  const userText = document.createTextNode(context.user?.name ?? '');
  userMarker.replaceWith(userText);
  input.value = `${context.status ?? ''}!`;
  for(const actor of context.choices ?? []) {
    choicesEnd.before(...actor.nodes);
  }
  select.value = context.status ?? '';
  let p;
  let userText2;
  let editingEdit;
  function makeEditingEdit() {
    cardEditingEditView ??= template('<p>Editing <!></p>');
    const part = cardEditingEditView.cloneNode(true);
    p = part.firstChild;
    const userMarker2 = p.firstChild.nextSibling;
    p.setAttribute('class', `edit edit--${machine.context.status ?? ''}`);
    userText2 = document.createTextNode(machine.context.user?.name ?? '');
    userMarker2.replaceWith(userText2);
    return [...part.childNodes];
  }

  const listeners = new Set<(machine: any) => void>();
  let busy = false;
  const queue: any[] = [];
  const states: Record<string, any> = {
    shown: {
      focus(event: any) {
        machine.context = { ...machine.context, focus: 'card--focused', status: event.data };
        div.setAttribute('class', `card card--${machine.context.status ?? ''} ${machine.context.focus ?? ''}`);
        a.setAttribute('href', `/u/${machine.context.user?.id ?? ''}?tab=${machine.context.status ?? ''}&page=2`);
        input.value = `${machine.context.status ?? ''}!`;
        select.value = machine.context.status ?? '';
        if(p) {
          p.setAttribute('class', `edit edit--${machine.context.status ?? ''}`);
        }
        machine.state = 'shown';
      },
      blur() {
        machine.context = { ...machine.context, focus: null };
        div.setAttribute('class', `card card--${machine.context.status ?? ''} ${machine.context.focus ?? ''}`);
        machine.state = 'shown';
      },
      rename(event: any) {
        machine.context = { ...machine.context, user: event.data };
        div.setAttribute('data-note', `say "hi" & ${machine.context.user?.name ?? ''}`);
        a.setAttribute('href', `/u/${machine.context.user?.id ?? ''}?tab=${machine.context.status ?? ''}&page=2`);
        userText.data = machine.context.user?.name ?? '';
        if(userText2) {
          userText2.data = machine.context.user?.name ?? '';
        }
        enterEditing();
      },
      add(event: any) {
        machine.context = {
          ...machine.context,
          choices: [
            ...(machine.context.choices ?? []),
            createChoice({
              context: {
                label: event.data
              }
            }).start()
          ]
        };
        choicesEnd.before(...machine.context.choices.at(-1).nodes);
        select.value = machine.context.status ?? '';
        machine.state = 'shown';
      }
    },
    editing: {
      done() {
        exitEditing();
        machine.context = { ...machine.context, user: null };
        div.setAttribute('data-note', `say "hi" & ${machine.context.user?.name ?? ''}`);
        a.setAttribute('href', `/u/${machine.context.user?.id ?? ''}?tab=${machine.context.status ?? ''}&page=2`);
        userText.data = machine.context.user?.name ?? '';
        if(userText2) {
          userText2.data = machine.context.user?.name ?? '';
        }
        machine.state = 'shown';
      }
    }
  };
  function enterEditing() {
    machine.state = 'editing';
    editingEdit ??= makeEditingEdit();
    editSlot.before(...editingEdit);
  }
  function exitEditing() {
    for(const node of editingEdit) {
      node.remove();
    }
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine: any = {
    state: 'shown',
    context,
    dom,
    nodes,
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
      notify();
      return machine;
    },
    stop() {
      for(const actor of machine.context.choices ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
