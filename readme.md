# liblucy

__liblucy__ is the core piece of [Lucy](https://lucy.spooky.click/) the DSL. It contains the core compiler that is compiled to wasm for usage in JavaScript environments such as Node.js. It also includes the CLI compiler, `lucyc`.

## Output

The compiler turns a Lucy file into a module of plain JavaScript state machines, with no runtime library: one exported factory per machine (`createLight` for `machine light`, a default export for the file's unnamed machine), each a small set of ordinary functions for just what that machine does.

```js
import createMachine from './toggle.js';

const machine = createMachine({ context: { count: 0 } });
machine.subscribe(m => render(m.state, m.context));
machine.start();
machine.send('toggle');
machine.send({ type: 'set', data: 5 });
console.log(machine.state, machine.context);
machine.stop();
```

- `createMachine({ context, actions, guards, assigns, delays, services })`: the options supply what the Lucy source names with `:symbols`, each called as `(context, event)`, or `(context, event, refs)` in a machine whose view names elements (see [Views](#views)); a `services` entry returns a promise for `invoke(:name)`, and for `spawn(:name)` is called with `{ parent }` and returns an unstarted machine. Only the options a machine uses are read.
- A machine that uses `send(parent, event)` sends to whatever created it: the machine that spawned or invoked it, or the `parent` option (anything with a `send`) when you create it yourself. Without a parent the send does nothing. An imported factory given to `spawn` is called with `{ parent }` too. Spawning into a context key that already holds a machine stops that one first. `stop(key)` stops the machine a key holds and sets the key to `null` (see [below](#lists-of-machines)).
- `state` is the current state's name, or a dotted path such as `'red.walk'` inside a nested machine. `context` is a plain object, replaced (not mutated) by assigns: each one on its own makes a new object, and two or more in a row make one between them, each seeing the ones before it. `done` becomes `true` when a final state is entered.
- A transition leaves its state and enters its target, running their exit and entry actions, except where the target is inside the state that handles it: `go => live.b` in `live` (or a target at any depth, `live.b.two`) stays in `live`, without its exit or entry actions, and its timers and invoke carry on; only the state active inside it is left. This is SCXML's internal transition, and XState's default. A target written through an ancestor (`live.b` from `live.a`) likewise stays in the nearest state that holds both. A transition to the state itself, or to one of its ancestors, leaves it and enters it again.
- `send(event)` takes a type or an `{ type, data }` object and runs the transition at once. An event sent while the machine is handling another (from an action, a listener, or an actor it sent to) is queued: it is handled after that transition and its notification, in order, before the outermost `send` returns. If a transition throws, the queue is dropped and the error reaches the caller. A machine that calls no code of its own has no queue. `subscribe(listener)` calls the listener with the machine after each change and returns an unsubscribe function. `start()` enters the initial state (entry actions, timers, invokes) and returns the machine; `stop()` clears timers, drops pending invokes, stops invoked and spawned children, and clears the listeners.
- Every module comes with a `.d.ts` that types each factory's options and the machine it returns: `lucyc --out-file toggle.js` writes `toggle.d.ts` beside it, and `compile()` returns it as `dts`. `TContext` is the type of the whole context, but the `context` a machine is created with is partial, as it assigns the rest itself: `createClock({ context: {} })` type-checks (inputs without a default are still required). When the whole context is given, `TContext` is inferred from it; when only part is, each key is `any`, unless `TContext` is given as a type argument, after the side (below). Every type parameter has a default, so a machine's type can be named bare: `const clocks: ClockMachine[]`.
- A factory's first type argument is the side the calling code is on, `'dom'` (the default) or `'ssr'`, the [targets](#targets)' names: `createClock<'ssr'>(options)` in code that renders on a server. The options and the machine follow it: on the `'ssr'` side there is no `hydrate` option, and a machine with a view is `ClockServerMachine`, with `render()`. A module's declarations are the same for every target, so code on either side checks against the one `.d.ts`. The side is in the types only, and nothing checks it's right. A machine without a view is the same on both sides. The context's type comes second: what was `createClock<ClockContext>()` before the side is `createClock<'dom', ClockContext>()`. With a side given, the context isn't inferred from what's passed (TypeScript infers all type arguments or none), so its keys are typed as declared, or `any`.
- Errors fail the compile; warnings don't. Each says where in the file it is, where it's about one place: `lucyc` prints a warning as `light.lucy:9:14: State [on] is final, so its transitions are never taken.`. `compile()` prints them as `lucyc` does, and returns the warnings as `warnings`, each with its `message`, `line` and `column`; `{ print: false }` stops it printing them, for a tool that reports them itself. A compile that fails throws, with the errors and warnings in the error's `diagnostics`.
- `lucyc --ts` (and `compile(source, filename, { format: 'ts' })`, which returns `ts`) compiles to one TypeScript module instead: the same code with those types in it. Its syntax is erasable, so Node runs it as it is. The types are those of the factories; the code inside them is marked `// @ts-nocheck`, as it is generated and uses `any` for the events.

## Typed events

A machine can declare its events, and the type of the data each carries:

```lucy
use './types' { User }

machine session {
  event login(User)
  event rename(string)
  event logout

  initial state anonymous {
    login => assign(user) => active
  }

  state active {
    rename => assign(name)
    logout => anonymous
  }
}
```

- A type is a single name: one imported with `use`, or one TypeScript already knows (`string`, `number`, `MouseEvent`). Give any other type (`string[]`, a union) a name in a `.ts` file and import it. A name used as an event's type is imported as a type only: the JavaScript leaves it out and the `.d.ts` has `import type`.
- The type is that of the event's `data`: `machine.send({ type: 'login', data: user })`.
- Events are declared in a top-level `machine { }` block, for that machine and the machines nested in its states. An event has one type, whichever state handles it.
- The declarations change nothing in the JavaScript. The compiler warns about a transition on an event the machine doesn't declare, a declared event no state handles, `assign(key)` on an event declared without data, and `send(child, event)` to a machine spawned from the same file, or to a list of them, that doesn't declare `event`. A machine that declares no events is not checked.
- In the `.d.ts`, the machine's events become `SessionEvents` (by name, so `SessionEvents['login']` types the event parameter of an imported guard or action) and their union `SessionEvent`. `send` takes a `SessionEvent`, or the name alone for an event without data. What the options supply is typed with the events it is used on, and the `context` passed in has to be able to hold the data that `assign(key)` stores.

## Values

Lucy names values; it never computes them. Wherever a value goes (the second argument of `assign`, a line of a spawn's or an invoke's block, the data of a `send`), it is one of:

- a literal: a string, `'text'` or `"text"`, with JavaScript's `\n`, `\t`, `\\`, `\'` and `\"` escapes; a number, `0`, `-1`, `2.5`; `true`, `false` or `null`;
- a path: `event.data`, `context.key`, or deeper, `event.data.user.name`, `context.user.name`. A name after the first may not be there (`event.data?.user?.name` in the output), and then the value is `undefined`;
- `self` (the machine) or `parent` (its parent);
- in the block of a spawn in an `each`, `item`, the element, or a path from it, `item.message` (see [Lists of machines](#lists-of-machines));
- a function, from `use` or a `:symbol` in `assigns`, called with `(context, event)`.

```lucy
machine session {
  initial state introducing {
    => assign(state, '–') => assign(done, false) => assign(count, 0) => ready
  }

  state ready {
    login => guard(event.data.ok) => assign(name, event.data.user.name) => ready
    rename => guard(!locked) => assign(name, event.data) => ready
  }
}
```

- A guard takes a function (from `use`, a `:symbol` or a named guard), or a key or a path, whose value is tested: `guard(done)` is `guard(context.done)` when no function is called `done`.
- `is(state)` tests the machine's state, and `is(key, state)` the state of the machine kept in a key (see [States in guards and views](#states-in-guards-and-views)): `guard(is(tabs, js))`.
- `!` is the one operator, on a key, a path or `is` in a guard or a view's binding: `guard(!done)`, `guard(!event.data.ok)`, `hidden={!running}`, `hidden={!is(tabs, js)}`. It doesn't go on a function: name the opposite in the host instead.
- Nothing else computes: arithmetic, comparisons, `&&` and `||`, `?:` and `??`, template strings and calls with arguments are errors that say so. Name a function in the host that does it, and use it by name. Guards in a row must all pass, so `=> guard(a) => guard(b)` is the `&&` of two guards.

## Inputs

A machine can declare what it has to be given when it is created, and a machine that spawns it gives those in a block after the spawn:

```lucy
use './types' { Storage }

machine todoItem {
  input title(string)
  input storage(Storage)

  initial state active {
    rename => assign(title) => active
  }
}

machine todoList {
  initial state ready {
    add => assign(todo, spawn(todoItem) {
      title = event.data
      storage = context.storage
    }) => ready
  }
}
```

- An input is a key of the machine's context: the spawned machine starts with `{ title, storage }` as its context, and reads and assigns them like any other key. The type, as for an event, is optional and a single name.
- The block has one `name = value` to a line. A value is any of those [above](#values): a literal, a path, `self` (the spawning machine), `parent` (its own parent), or a function, from `use` or a `:symbol` in `assigns`, called with `(context, event)`.
- An input can have a default, a literal, which it has when its creator doesn't give it: `input label(string) = 'Untitled'`, `input count = 0`. The factory starts from the defaults and puts the given context over them, so a spawn can leave the input out without a warning, and in the `.d.ts` the input is optional (`label?: string`), typed from its literal when it has no type of its own. A machine whose inputs all have defaults can be created without a `context`.
- An imported factory or a `services` entry given to `spawn` is called with `{ context, parent }`, the inputs being the context.
- `send(actor, event)` passes on the data of the event being handled. A third argument, a value of the same kinds, is the data instead: `send(parent, removed, self)` tells the parent which machine was removed, and `send(todo, rename, context.name)` sends a key of the context.
- A line that starts with a `:symbol` gives the machine one of its symbols instead: `:canDelete = :canDeleteTodo` or `:log = log`. The function, one from `use` or one of the spawning machine's own symbols, is handed over as it is, not called, and goes in the option the spawned machine uses it in (`guards.canDelete`), never in its context. A symbol of its own that a machine gives away is one its creator has to supply, in the same option, even if it only passes it on. This works for a machine of the same file; for anything else, the compiler warns.
- The compiler warns about a spawn that leaves out a symbol the machine uses, or gives one it doesn't.
- A machine that is invoked is given both the same way, in the invoke's block beside its transitions: `invoke(countdown) { seconds = event.data` / `:more = :keepGoing` / `done => idle }`. It is a spawned machine that lives as long as the state. What it sends its parent, the state handles as its own events. An invoked function takes neither: it is called with the context and the event.
- The compiler warns about a spawn that leaves out an input the machine declares, or gives one it doesn't, and about an `invoke` of a machine with inputs, which can't give any. A machine that declares no inputs is not checked.
- In the `.d.ts`, the inputs are `TodoItemInput`, and `createTodoItem` has to be given a `context` that holds them.

## Lists of machines

`assign(key, spawn(machine))` keeps one machine. To keep many, `append` adds what a spawn makes to a list, and `remove` takes a machine out of it:

```lucy
machine todoList {
  initial state ready {
    add => append(todos, spawn(todoItem) {
      title = event.data
      list = self
    }) => ready
    removedTodo => remove(todos, event.data) => ready
  }
}
```

- `append(key, spawn(...))` adds the new machine to the list in `context[key]`, which need not exist yet. The list, like the context, is replaced and not changed.
- `remove(key, value)` stops the machine and takes it out of the list, if it is in it; if it isn't, nothing happens. The value is a path: `event.data`, `context.key`, or deeper.
- `stop()` stops every machine in the list. A machine that reaches a final state stays in the list until it is removed.
- `send(key, event)` to a list sends the event to every machine in it, in order: `runAll => send(cells, run)`. It goes over the list as it was when the send ran, so a machine removed or appended meanwhile is neither skipped nor sent to twice. The data is as for one machine, the data of the event being handled or a third argument (`send(cells, run, self)`), and a function given for it is called once, for all of them. What the machines send their `parent` meanwhile is queued, and handled after, in order. An empty list, or one nothing has appended to yet, is sent nothing.

A machine kept in a key with `assign(key, spawn(...))` is stopped with `stop(key)`, which also sets the key to `null`:

```lucy
machine console {
  initial state running {
    @entry => assign(link, spawn(runner))
    exit => stop(link) => idle
  }
  state idle {}
}
```

- A key that holds nothing is only set to `null`, and `is(link, ...)` is then false. A view that shows the machine, `{link}`, takes its view out (see [Views](#views)), and whatever shows the key through a path (`{link.state}`) is set again, as after an assign.
- The key must be one the machine spawns into. `stop` of a list (use `remove` or `clear`), of a key nothing spawns into, of `context.link` (write `stop(link)`), and of `self`, `parent` or a path are errors.
- `stop` is a keyword only where it is called, `stop(...)`, so a state called `stop` can still be a target, and an event can be called `stop`.

A list can also be emptied, trimmed, and made from an array:

```lucy
use './host.js' { diagnosticsOf }

machine report {
  initial state ready {
    compiled => clear(problems) => append(problems, each(diagnosticsOf, spawn(problem) {
      where = item.line
      text = item.message
    }))
    logged => append(log, spawn(entry) { text = event.data }) => trim(log, 200)
    fixed => clear(problems)
  }
}
```

- `clear(key)` stops every machine in the list and leaves it empty.
- `trim(key, count)` keeps the last `count` machines, the newest, and stops the rest. The count is a whole number above 0, written in the source.
- `append(key, each(source, spawn(machine) { ... }))` makes and starts a machine for each element of an array, in order, and adds them to the end of the list. The source is a path (`context.items`, `event.data`) or a function, from `use` or a `:symbol` in `assigns`, called with `(context, event)`; if it isn't there, nothing is added. In the spawn's block, `item` is the element, and `item.message` a path from it (`item?.a?.b` past the first name, as for `event.data`). A function in the block is still called with the context and the event, not the element.
- Replacing a list is `clear`, then `append`. An `each` that runs again adds again.
- A list is changed only by these and `remove`, which stop what they take out: `assign` of a value to a key that `append` fills is an error, as are `clear` and `trim` of a key nothing appends to.
- `append`, `remove`, `clear` and `trim` are keywords where an action goes, so a state can't be called any of them and be a transition's target. An event still can. `each` is only a keyword in an `append`, and `item` only in the block of the spawn in an `each`.
- The compiler warns about a key that `assign` spawns into and `append` adds to. A spawn in an `each` is checked for its inputs and symbols as any spawn is, and a `send` to a list for the events its machines declare, as a send to one machine is.

## Views

A machine can have a view: HTML in a `view { }` block, which shows keys of its context, and which the compiler keeps up to date without comparing anything.

```lucy
use './dom.js' { inputValue }

machine greeter {
  initial state idle {
    input => assign(name, inputValue)
    save => saving
  }

  state saving {
    done => idle

    view(status) {
      <p class="status">Saving…</p>
    }
  }

  view {
    <span class="greeting">Name: {name}</span>
    <input type="text" value={name} on:input={input}>
    {part(status)}
  }
}
```

```js
const greeter = createGreeter({ context: { name: 'Ada' } }).start();
document.body.append(greeter.dom);
```

- `{key}` shows a key of the context as text. `attr={key}` binds an attribute to one: `value`, `checked`, `selected` and `indeterminate` are set as properties, and any other is there for `true` and other values, as written, and gone for `false`, `null` and `undefined`. `aria-` and `data-` attributes are strings, so they write `true` and `false` as words (`aria-selected="false"`), as React does; `null` and `undefined` still remove them. (Earlier versions wrote `data-open={true}` as `data-open=""`.)
- A `<textarea>` and a `<select>` have no attribute for their value, so `value={key}` on them is the property only: a textarea's is its text and a select's is the option chosen. A select's is set once its options are in it, and again whenever a list of machines inside it changes, as the option may be new. On the server, a textarea's value is rendered as its text, and the option of a select whose value (or else text) it is gets `selected`; a list of machines in the select passes the value to each one's `render()`, so a machine whose view is an option marks its own. A value written in the markup, `<textarea value="Notes">`, is the textarea's text. A textarea's text can't show a key, `<textarea>{text}</textarea>` (its text is raw, so the markers would show): bind its value instead.
- An attribute's quoted text can have bindings in it, a mixed attribute: `class="cell cell--{status} {focus}"`, `href="/u/{user.id}?tab={tab}"`. Each is a key, a path from one, or a literal (folded into the text when compiled, so `{'{'}` writes a brace), shown as text is: nothing for `null` and `undefined`, and anything else as its string. A flag is a key that holds its modifier or `null` (`assign(focus, 'cell--focused')`, `assign(focus, null)`). The attribute is always there, with its text as written; when a key in it is assigned, the whole attribute is set again (once after a run of assigns, whichever of its keys the run assigns). `value` is set as the property; `checked`, `selected`, `indeterminate`, `on:` events and the `value` of a `<textarea>` or `<select>` can't be mixed, and nor can `!`, which would show as `true` or `false`. In the text, `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&nbsp;` and numeric references are decoded, an `&` that starts none is itself, and another named reference is an error.
- A binding can also be a path from a key, `{user.name}` or `title={user.name}`, which changes when the key is assigned (and, for a list, when `append` or `remove` changes it: `{todos.length}`); a key or a path negated, `hidden={!running}`; a state, `aria-selected={is(js)}` or `hidden={!is(tabs, lucy)}` (see [below](#states-in-guards-and-views)); or a literal, `{'text'}` or `hidden={true}`, which never changes, so it is part of the markup: text, an attribute as written, a bare attribute for `true` (`"true"` for an `aria-` or `data-` one), and none for `false` or `null` (`"false"` for `aria-` and `data-`). Nothing else: a binding never computes.
- `on:event={name}` sends the machine the Lucy event `name`, with the DOM event as its data, on any DOM event. Calling `preventDefault` is up to an action.
- Attribute names with a colon are Lucy's when they start with `on:`, `set:` or `ref:`, so a plain name is always HTML's. Any other prefix is HTML's too, as SVG's `xlink:href` is. `set:` with any name but `html` is an error.
- `set:html={key}` makes a key's value the element's content, as HTML: `<pre set:html={highlighted}></pre>`. It isn't escaped, by design: the host says the HTML is safe, so never put text from users in it unescaped. It takes a key or a path, as other bindings do, but no literal (write markup in the view itself), no `!`, and it can't be in a mixed attribute. The element is empty in the view, and can't be a void element, a `<textarea>` or a `<select>`. A string is the HTML; in the browser a DOM node (an SVG drawn by a layout function, say) is put in as it is; `null` and `undefined` show nothing. When the key is assigned, the content is set again as a whole. On the server the value has to be a string, and anything else makes `render()` throw a `TypeError` that names the binding.
- `ref:name` names an element, and every host function the machine calls with `(context, event)` (actions, guards, assigns, delays and services) gets the machine's refs third: `focusEditor(context, event, refs)` can call `refs.editor.focus()` for `<textarea ref:editor>`. A ref has no value, and a name is used once in a machine's view and its parts. Each machine has its own refs, so two on a page don't mix them up, and a machine in a list has its own, which the functions it is given get. A ref in a part is `null` while the part isn't shown, and every ref is `null` on the server. The declarations type them, as `CellRefs`: each element's DOM type (`HTMLTextAreaElement` for a `<textarea>`, `HTMLElement` for one without its own, `SVGSVGElement` and `SVGElement` in an `<svg>`), or `null`. A machine that names no refs calls its host functions with the context and the event only.
- `{key}` where the key is a list of machines with views (`append(key, spawn(x))`) shows their views, in order. `append` adds the new one's nodes at the end (an `each`, all of the new ones'), `remove` takes its nodes out, and `clear` and `trim` take out the nodes of each machine they stop; nothing else is touched. On the server, `render()` renders the list as it is, so a list made with `each` as the machine starts is in the HTML.
- `{key}` where the key keeps one machine (`assign(key, spawn(x))`) shows that machine's view in its place. It's how a piece of the page with states of its own is made: as a machine of its own, `{editor}` for `assign(editor, spawn(editor))`, rather than parallel states. When the key is assigned, the view of the machine it holds now goes where the old one's was, so spawning another machine into it replaces the view in place; `stop(key)` takes it out, and a key that holds nothing shows nothing. The machine's own events (`on:click` in its view) go to it, not through the parent. On the server, `render()` writes the machine's own `render()` there.
- A machine of the same file that is shown, in a list or kept in a key, must have a view: showing one without is an error. One from elsewhere (imported, or a `:symbol`) is taken to have one.
- `view(name) { }` in a state is a part of the view, put where the machine's view has `{part(name)}` while the machine is in the state (or one of its children), and taken out when it leaves. A part is made the first time and kept. It can show a list of machines, or a kept one, like the view: what's appended or spawned while the part isn't made goes in when it is, and while its state isn't active the part keeps what's added. A list, or a kept machine, shows in one place only, as a machine's nodes can't be in two; a second place is a warning, and shows nothing.
- The markup is parsed into a `<template>` once per module, and each machine clones it. The compiler knows every place a key is assigned, so the text or attribute that shows it is set right after the assign. `machine.dom` is the view, a fragment to attach, and `machine.nodes` its top-level nodes, which stay when attaching empties the fragment. Where the top level has a key's text, a list, a kept machine or a part, `nodes` is read when asked for, from the view's first node to its last, so it has what the list, the kept machine and the part hold now (a view that starts with a list, a kept machine or a part starts with an empty comment, to mark where it starts). A view needn't have one root element. Whitespace follows JSX's rule: text that is only whitespace with a line break goes, and lines are trimmed and joined with a space.
- A view is only in the top-level machines of a file, which have names. A machine without a view has no view code.

### States in guards and views

`is(state)` is true while the machine is in a state, and `is(key, state)` while the machine kept in a key is. It goes where a guard's test or a binding goes:

```lucy
machine tabs {
  initial state lucy {
    pick => js
  }
  state js {
    pick => lucy
  }

  view {
    <button aria-selected={is(lucy)} on:click={pick}>Lucy</button>
    <button aria-selected={is(js)} on:click={pick}>JS</button>
  }
}

machine playground {
  initial state idle {
    @entry => assign(sourceTabs, spawn(tabs))
    run => guard(is(sourceTabs, js)) => running
  }
  state running {}

  view {
    {sourceTabs}
    <pre hidden={!is(sourceTabs, lucy)}>...</pre>
    <pre hidden={!is(sourceTabs, js)}>...</pre>
  }
}
```

- It names a state and computes nothing: `!` goes before it, `!is(js)`, and nothing else goes with it. A nested state is its dotted path from the top, `is(live.compiling)`, and `is` of a state is true in any of its children: `is(live)` in `live.compiling`.
- The key keeps one machine: some `assign(key, spawn(...))` spawns into it. A key that `append` fills is an error (a list has no one state), as is a key nothing spawns into, `is(context.tabs, ...)` (write `is(tabs, ...)`), and `self`, `parent` or a path. A key that holds nothing makes it false.
- The state must exist: for the machine's own states and for a machine of the same file kept in the key, an unknown name is a compile error (with several machines spawned into the key, the state has to be one of theirs). A machine from elsewhere (imported, or a `:symbol`'s) isn't checked; its `state` is read as it is.
- A binding with `is` is set again when the state changes: the machine's own, right when it is set (before the new state's `@entry` actions run, for a state without children); and a kept machine's when it notifies its subscribers, when the key is assigned or stopped (it then follows the machine the key holds now), and before the machine handles each event, so that its view is current by then. A kept machine that sends its parent an event from a state's `@entry` finds the parent's panels already showing that state when the parent's action runs. (The state of a state with children is set after its `@entry`, once its child is entered, so `is` of it is still false during that `@entry`.)
- On the server `render()` reads the machine's state and the kept machine's as it renders, so the HTML is what the browser shows. With hydration the browser's machine sets nothing as it takes over, and sets the bindings again when the states change.
- Not in a mixed attribute: in quoted text a boolean would be the word, so `class="tab {is(js)}"` is an error. Style what the attribute already says (`[aria-selected=true]`), or keep a flag in a key. Not in `set:html` either.

### Targets

Where a view runs is a compile option, and each target's output has none of the other's code:

- `dom`, the default: the view is DOM, `machine.dom`, as above.
- `ssr` (`lucyc --target ssr`, `compile(source, filename, { target: 'ssr' })`): a server. The view is the string of HTML `machine.render()` returns, made from the machine's state and context when it's called. Text and attributes are escaped, each machine of a list renders its own view, and so does a kept machine, and a part is there while its state is. Nothing listens and no DOM is made.
- The declarations of a machine with a view name it as each target makes it, whatever the target: `ClockMachine` with `dom` and `nodes`, and `ClockServerMachine` with `render()` in their place. Server code says its side, and gets the server's machine with no cast: `createClock<'ssr'>(options).start().render()`.

### Hydration

`lucyc --hydrate` (`{ hydrate: true }`) compiles both targets for hydration, so the browser takes over the HTML the server rendered instead of making its own:

- With `ssr`, `render()` puts `<!--[-->` and `<!--]-->` around each key's text, list, kept machine and part, so the browser can find them, and so text stays a node of its own. The content of a `set:html` element needs none, as the element is found and its content set as a whole.
- With `dom`, a machine with a view takes the nodes under its `hydrate` option (required in the declarations, except on the `'ssr'` side: `createClock<'ssr'>()` takes none), an element whose children are what `render()` returned, and keeps them: each key's text node, the elements that listen or show an assigned key. It sets nothing the server already rendered but the value of a `<textarea>` or `<select>`, which it sets from the context, and has no markup to parse: the content of a `set:html` element stays as the server rendered it until its key is assigned. Its refs are the server's elements. Lists, kept machines and parts are made again as the machine starts, in the places the server's were. The machine must start with the context the server rendered it with.
- A machine the module spawns, such as an item of a list or a machine kept in a key, still makes its own view, since it can be made after the page loads.
- Without `--hydrate` there is no code for it on either side.

## Contributing

See the [contributing page](https://lucy.spooky.click/docs/contributing/) for information on how to build liblucy and the workflow for making changes.

## License

BSD-2-Clause
## Building

The wasm module, `dist/lucy.wasm`, is built with clang from [wasi-sdk](https://github.com/WebAssembly/wasi-sdk), statically linking wasi-libc. It imports nothing, and `liblucy.mjs` drives it through the standard WebAssembly API, with `main-node.mjs` and `main-browser.js` loading it. `scripts/get_wasi_sdk` downloads the pinned wasi-sdk release into `~/.cache/wasi-sdk`, where the Makefile looks for it (set `WASI_SDK` to use another copy):

```sh
scripts/get_wasi_sdk
make all
```

The native compiler, `bin/lucyc`, only needs a C17 compiler: `make bin/lucyc`. Run the tests with `make test`, after `npm install` for TypeScript, which `make test-types` uses to check the declarations with `tsc --strict` (`scripts/test_types`). The code builds without warnings under the strict set in the Makefile; `make WERROR=1 ...` makes them errors, as CI does.

`src/README.md` describes how the sources are laid out and the conventions they follow.

`make test-sanitize` checks for memory errors and leaks: it runs the tests, and every `.lucy` file under `test/`, through native builds with AddressSanitizer and UndefinedBehaviorSanitizer. It needs GCC or Clang on Linux.
