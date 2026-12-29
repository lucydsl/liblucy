#pragma once

/*
 * The JavaScript printer's internals, shared by the files in js/ (apart
 * from js_builder, which has a header of its own).
 *
 * The printer first builds a model of the program (model.c): a JSMachine
 * for each top-level machine and a JSState for each state, nested ones
 * included, with the names the output uses for them and flags saying what
 * code each needs. The other files print from the model.
 */

#include <stdbool.h>
#include <stddef.h>

#include "../ast/node.h"
#include "../ast/program.h"
#include "../diagnostic.h"
#include "../support/arena.h"
#include "../support/str_builder.h"
#include "../support/str_map.h"
#include "../support/str_set.h"
#include "../support/string_list.h"
#include "js_builder.h"

typedef struct JSMachine JSMachine;
typedef struct JSState JSState;
typedef struct JSEvent JSEvent;

// JSState.flags: what the output has for a state.
#define STATE_NEEDS_ENTER       (1u << 0) // an enterX function
#define STATE_NEEDS_EXIT        (1u << 1) // an exitX function
#define STATE_ENTER_TAKES_EVENT (1u << 2) // enterX(event)
#define STATE_EXIT_TAKES_EVENT  (1u << 3) // exitX(event)
#define STATE_NEEDS_ALWAYS      (1u << 4) // an alwaysX function
#define STATE_ENTER_TAKES_CHILD (1u << 5) // enterX(event, enterChild = ...)

// What a state's invoke() runs.
typedef enum InvokeKind {
  INVOKE_NONE,
  INVOKE_PROMISE, // a function returning a promise
  INVOKE_MACHINE, // a machine from this file
} InvokeKind;

struct JSState {
  StateNode* node;
  JSMachine* machine;
  // The compound state this one is nested in, or NULL at the top level.
  JSState* parent;
  JSState* next;
  // The states of the nested machine, if this state has one.
  JSState* child;
  JSState* initial;
  MachineNode* nested;
  const char* name;  // walk
  const char* path;  // red.walk
  const char* ident; // RedWalk, as in enterRedWalk
  const char* var;   // redWalk, as in redWalkTimer
  unsigned flags;
  // A final state of the top-level machine: entering it finishes the
  // machine. Final states of nested machines are just states.
  bool top_final;
  // A transition from inside it targets a state outside it, so it can be
  // left by something other than its own transitions.
  bool left_from_inside;
  size_t delay_count;
  InvokeKind invoke_kind;
  JSMachine* invoked;
  // Its part of the machine's view, view(name) { ... }, when the view has
  // a place for it: the variable that keeps its nodes (savingStatus), the
  // function that makes them (makeSavingStatus), and the module's variable
  // for its template (formSavingStatusView). NULL without one.
  const char* part_var;
  const char* part_make;
  const char* part_template;
  // A part whose top level has a list of machines has nodes that come and
  // go, so it is kept in its fragment while the state isn't active, and
  // this is the variable for its first node, which marks where it starts.
  const char* part_start;
};

// A text node of a view that shows a key of the context, or an attribute
// bound to one, which the output changes when an assign does.
typedef struct JSViewText {
  const char* key;
  // What it shows of the key: a path from it, {user.name}, and whether
  // it is negated, {!done}.
  PathStep* path;
  bool negate;
  // The text node's variable, or the element's.
  const char* var;
  // The attribute, or NULL for a text node.
  const char* attribute;
  // For a mixed attribute, class="tab {kind}", the attribute, set as a
  // whole when any key in it is assigned.
  const ViewAttribute* mixed;
  // For set:html={key}, the element's content, set as a whole.
  bool html;
  // In a state's part, which isn't made until the state is first entered.
  bool in_part;
  struct JSViewText* next;
} JSViewText;

// A text node of a view that shows is(state) or is(key, state), or an
// attribute bound to one, which the output sets again when the state
// changes.
typedef struct JSViewIs {
  const IsExpression* is;
  // !is(...).
  bool negate;
  // The text node's variable, or the element's.
  const char* var;
  // The attribute, or NULL for a text node.
  const char* attribute;
  // In a state's part, which isn't made until the state is first entered.
  bool in_part;
  struct JSViewIs* next;
} JSViewIs;

// A key whose kept machine's state a view's is(key, state) shows: the
// function that sets those bindings again when the state has changed
// (showTabsState), the variable for the state they last showed
// (tabsState), and the one for the unsubscribe function of the machine
// the key holds (tabsUnsubscribe).
typedef struct JSViewWatch {
  const char* key;
  const char* show;
  const char* last;
  const char* unsubscribe;
  struct JSViewWatch* next;
} JSViewWatch;

// An element of a view named with ref:name, which host functions get in
// the machine's refs.
typedef struct JSViewRef {
  const char* name;
  ViewNode* element;
  // The state whose part it is in, or NULL for one in the view itself.
  JSState* state;
  // It is inside an <svg> (and not back in HTML through a foreignObject).
  bool svg;
  struct JSViewRef* next;
} JSViewRef;

// What the printer knows of a machine's view (view.c).
typedef struct JSView {
  // The module's variable for the template, made the first time a machine
  // of this kind is: greeterView.
  const char* template_var;
  // The text nodes that show keys.
  JSViewText* texts;
  // By key, the ViewNode marking where a list of machines' views go, and
  // by part name, the one where a state's part goes. Each one's var is
  // the marker they go before.
  StrMap* lists;
  StrMap* slots;
  // By key, the ViewNode marking where the view of the machine kept in
  // the key goes (assign(key, spawn(...))). Its var is the marker, and
  // its text the variable holding the machine whose view is shown there.
  StrMap* kept;
  // The names the view's variables have taken.
  StrSet names;
  // Its top level has nodes that come and go (a key's text, a list, a
  // kept machine, a part), so its nodes are a getter: from first to last, the variables
  // of the view's first and last nodes; or, for a machine that adopts,
  // its hydrate option's children.
  bool live_nodes;
  const char* first_var;
  const char* last_var;
  // Its top level has an <option> (or <optgroup>), so on a server its
  // render() takes the value of the <select value={key}> it is in, from
  // the machine whose list it is in, and marks its option selected by it.
  bool option_param;
  // Its elements named with ref:, in the order they are in the view and
  // then its parts. NULL when it names none, and then the machine has no
  // refs, and its host functions get only the context and the event.
  JSViewRef* refs;
  // The bindings to is(...), in the order they are in the view.
  JSViewIs* is_bindings;
  // The function that sets the ones of the machine's own state again,
  // after each change of it (showState), or NULL when there are none.
  const char* show_state;
  // The keys whose kept machines' states its bindings show, in order.
  JSViewWatch* watches;
} JSView;

// A :symbol a machine's options have to provide.
typedef struct JSSymbol {
  const char* name;
  // For an assign, the context key it sets.
  const char* key;
  // The events it is used on, or any_event when it is used somewhere
  // without an event of the user's (entry actions, immediate transitions,
  // timers, invoke results).
  StringList events;
  bool any_event;
  // The machine doesn't use it itself: it only gives it to a machine it
  // spawns (`:name = :symbol` in a spawn's block), which calls it with its
  // own context and events.
  bool forwarded;
  // The machine that calls one it is given gets its refs too.
  bool forwarded_refs;
  struct JSSymbol* next;
} JSSymbol;

// One of the bags in the options object, in the order the symbols were
// first seen.
typedef struct JSSymbolBag {
  JSSymbol* head;
  JSSymbol** tail;
  StrMap* by_name;
} JSSymbolBag;

// A context key that assign(key) sets from the data of declared events,
// with the types of those events' data.
typedef struct JSEventData {
  const char* key;
  StringList types;
  struct JSEventData* next;
} JSEventData;

/*
 * A machine's interface: what whoever creates it has to supply (the
 * :symbols it names, by the option they are in), and what its states
 * handle and store. The factory's parameters, the declarations and the
 * checks on the machines that spawn it are all made from this.
 */
typedef struct JSInterface {
  JSSymbolBag actions;
  JSSymbolBag assigns;
  JSSymbolBag guards;
  JSSymbolBag delays;
  // Both in the services option: functions that return a promise, for an
  // invoke, and ones that return an actor, for a spawn.
  JSSymbolBag services;
  JSSymbolBag actors;
  // The events its states have transitions on, in order.
  StringList events;
  StrSet event_set;
  // The context keys its assigns set, in order.
  StringList keys;
  StrSet key_set;
  JSEventData* event_data;
  // The events the machine makes itself that its states can get.
  bool has_delay;
  bool has_done;
  bool has_error;
  // The events it sends to whatever created it, with send(parent, event),
  // in order.
  StringList parent_events;
  // It uses its parent, to send to or to give to a machine it spawns, so
  // it takes the parent as an option.
  bool takes_parent;
} JSInterface;

// An event a machine declares with `event name` or `event name(Type)`.
struct JSEvent {
  const char* name;
  // The type of its data, or NULL when it carries none.
  const char* type;
  JSEvent* next;
};

// An input a machine declares with `input name` or `input name(Type)`.
typedef struct JSInput {
  const char* name;
  // Its type, or NULL when none is given.
  const char* type;
  // Its default, `input count = 0`, which it has when its creator doesn't
  // give it, or NULL. An input with one is optional.
  LiteralExpression* fallback;
  struct JSInput* next;
} JSInput;

struct JSMachine {
  MachineNode* node;
  JSMachine* next;
  // The machine's name, or NULL for the file's unnamed machine.
  const char* name;
  // The exported factory: createLight, or createMachine when unnamed.
  const char* factory;
  JSState* states;
  JSState* initial;
  bool has_final;
  // It calls code it doesn't own while it handles an event (an action, a
  // guard, an invoke, ...), which may send it another: so it queues the
  // events sent to it meanwhile, and handles them afterwards.
  bool queued;
  // It has transitions that send() doesn't start (a timer's, an invoke's,
  // entering the initial state), which a queued machine does through run().
  bool needs_run;
  // One of those can happen during another transition: an invoked machine
  // finishing as soon as it starts.
  bool run_nests;
  // The events it declares, in order. NULL when it declares none, and
  // then its events are whatever its states handle.
  JSEvent* events;
  // The inputs it declares, in order: keys of its context that whoever
  // creates it supplies. NULL when it declares none.
  JSInput* inputs;
  // What it needs supplied and what it handles.
  JSInterface* interface;
  // Its view, or NULL without one.
  JSView* view;
  // The keys that hold a list of machines (append fills them, and no
  // assign spawns into them), so a send to one goes to each machine in it.
  StrSet lists;
  // A machine of the module spawns it.
  bool spawned;
  // Hydrating on the DOM: it takes the nodes the server rendered, from
  // its hydrate option, rather than making its own. Every machine with a
  // view does, except those that are spawned.
  bool adopts;
  // For is(key, state) (is.c): by key, the machines assign(key, spawn(...))
  // keeps in it, and the keys append fills. Made when first needed.
  StrMap* kept_machines;
  StrSet appended;
};

/*
 * The printer's state for one compile. js_print owns it, on its stack.
 * Everything it points to is in arena (the AST included), except jsb.
 */
typedef struct Printer {
  Arena* arena;
  // Where warnings go. The compile's result owns it.
  DiagnosticList* diagnostics;
  const char* source;
  // The file the source was read from, for errors.
  const char* filename;
  // An error was reported, so the compile fails.
  bool failed;
  Program* program;
  JSBuilder* jsb;
  JSMachine* machines;
  // `action name = ...` and `guard name = ...`, by name.
  StrMap* bindings;
  // Imports renamed in the output, by name, as they share a name the output
  // uses for itself (printer_import_name); and the aliases.
  StrMap* import_names;
  StrSet import_aliases;
  // The names used as the types of events. An import with one of these
  // names is a type, which the JavaScript leaves out.
  StrSet type_names;
  // The names of the output's own variables for the queue: busy, queue and
  // run, or busy2 and so on when the source imports something of that name.
  const char* busy;
  const char* queue;
  const char* run;
  // Likewise the variable for the machine's parent, and the one for a
  // machine in a list.
  const char* parent;
  const char* actor;
  // The variables for a view: its fragment and top-level nodes, and the
  // function that parses markup. Free of the imports, like the others.
  const char* dom;
  const char* nodes;
  const char* template;
  // The function that sets an attribute bound to a key, emitted when a
  // view has one that isn't set as a property.
  const char* attr;
  bool needs_attr;
  // An aria- or data- attribute is bound, which the attr function writes
  // true and false in as words.
  bool needs_attr_words;
  // The function that sets an element's content from set:html={key}, and
  // the variable for a machine's refs.
  const char* html;
  bool needs_html;
  const char* refs;
  // For the ssr target: the function that escapes text for HTML, and the
  // one that makes a view's string.
  const char* escape;
  const char* render;
  // For hydration on the DOM: the option a factory takes the server's
  // nodes from, and the helpers that find a key's text node and clear a
  // list's or a part's place.
  const char* hydrate_option;
  const char* claim_text;
  const char* clear_region;
  // The machine being printed.
  JSMachine* machine;
  // Printing TypeScript: each factory comes after its types, and what it
  // declares is annotated (printer_any).
  bool ts;
  // Printing a run of assigns, which reads and writes its own copy of the
  // context, `context`, until the run ends.
  bool in_assigns;
  // After a run of assigns, the mixed attributes it has set already
  // (element and attribute), so that one with two of its keys is set once.
  StrSet* view_once;
  // The ssr target: views are strings, from render().
  bool ssr;
  // For hydration: render() marks each key's text, list and part, and on
  // the DOM a machine that adopts takes the server's nodes.
  bool hydrate;
} Printer;

/* interface.c: note which machines of the module are spawned. */
void printer_mark_spawned(Printer*);

/* printer.c */

/* Report an error at offset in the source, which fails the compile. */
void printer_error_at(Printer*, size_t offset, const char* message);

/* Warn about something at offset in the source. The format is printf's; a
 * final newline is dropped. */
void printer_warn_at(Printer*, size_t offset, const char* format, ...) STR_BUILDER_PRINTF(3, 4);
/* Warn about a state or a machine, at its name in the source. The format
 * is printf's; a final newline is dropped. */
void printer_warn_state(Printer*, const JSState* state, const char* format, ...)
  STR_BUILDER_PRINTF(3, 4);
void printer_warn_machine(Printer*, const JSMachine* machine, const char* format, ...)
  STR_BUILDER_PRINTF(3, 4);

/* Warn that something can't be printed, with text as lucyc prints it. */
void printer_warn(Printer*, LucyStream stream, const char* text);
void printer_warnf(Printer*, LucyStream stream, const char* format, ...)
  STR_BUILDER_PRINTF(3, 4);
/* The text of a span of the source, as an arena string. */
const char* printer_span(Printer*, SourceSpan);
/* name with its first letter in upper case, as an arena string. */
const char* printer_capitalize(Printer*, const char* name);
/* An arena string of the parts joined. */
const char* printer_concat(Printer*, const char* a, const char* b);
/*
 * The type annotation of something a factory declares, when printing
 * TypeScript: ": any", or "" in JavaScript. The factory's own types are
 * those of its declaration (dts.c), which is what callers see; inside it
 * the events and the machine are untyped.
 */
const char* printer_any(const Printer*);
/* The parameter list of a function that takes the event, or nothing. */
const char* printer_event_param(const Printer*, bool has_event);

/* model.c */

void printer_build_model(Printer*);
/* The top-level machine called name, or NULL. */
JSMachine* printer_find_machine(Printer*, const char* name);
/*
 * The state a transition from source goes to. Targets name a state of the
 * same machine as source, or a state inside one (`idle.errored`). NULL if
 * there is no such state (printer_build_model warns about those).
 */
JSState* printer_resolve_target(Printer*, JSState* source, Expression* dest);
/* The state a transition from source to dest leaves: source, or the
 * ancestor of source at the level dest was found at. NULL for an internal
 * transition, which leaves only what's inside a state it stays in. */
JSState* printer_transition_scope(Printer*, JSState* source, Expression* dest);
/* For a transition to a state inside the one that handles it (`live.b`
 * from `live`), the state it stays in, whose active child it leaves.
 * NULL for any other transition. */
JSState* printer_transition_within(Printer*, JSState* source, Expression* dest);
/* Leave whichever child of state is active, calling its exit function. */
void printer_print_exit_children(Printer*, JSState* state, bool has_event);
/* The state that is active when state is entered without saying which of
 * its children to enter: state itself, or its initial child's leaf. */
JSState* printer_leaf(JSState*);
/* Whether a transition's code uses the event. */
bool printer_transition_takes_event(Printer*, JSState* owner, TransitionNode*);
/* Whether entering the target of a transition from owner uses the event. */
bool printer_enter_takes_event(Printer*, JSState* owner, Expression* dest);
/*
 * The state whose enter function (or state assignment) a transition from
 * owner to dest goes through: the target itself, or the state at owner's
 * level the target is nested in, when the way down has entry work. NULL
 * for an unknown target. *target_out gets the target itself.
 */
JSState* printer_enter_point(Printer*, JSState* owner, Expression* dest, JSState** target_out);
/* The name of the event an event transition is on. */
const char* printer_event_name(TransitionNode*);
/* The nearest state above state that has a transition on event, or NULL. */
JSState* printer_find_ancestor_handler(JSState* state, const char* event);
/* A state's first transition on event, or NULL. */
TransitionNode* printer_find_event_transition(JSState*, const char* event);
/* The first transition on event in a list of them, or NULL. */
TransitionNode* printer_find_event_transition_in(TransitionNode*, const char* event);

/* event.c */

/* Set machine's events from its `event` declarations. */
void printer_build_events(Printer*, JSMachine*);
/* Set machine's inputs from its `input` declarations. */
void printer_build_inputs(Printer*, JSMachine*);
/* The input machine declares as name, or NULL. */
JSInput* printer_find_input(JSMachine*, const char* name);
/* The event machine declares as name, or NULL. */
JSEvent* printer_find_event(JSMachine*, const char* name);
/*
 * Warn about what machine's states do that its declarations, or those of
 * a machine it spawns, don't allow. Every machine's events must be built.
 */
void printer_check_events(Printer*, JSMachine*);
/* Whether name is used as an event's type, so that an import of it is a
 * type import. */
bool printer_is_type_name(Printer*, const char* name);

/* interface.c */

/* Set machine's interface from its states. Its events must be built. */
void printer_build_interface(Printer*, JSMachine*);
/* Whether the machine names anything its creator has to supply. */
bool printer_interface_needs_options(const JSInterface*);
/*
 * The bags of an interface, by number, and the option each is in. The last
 * two, services and actors, are both in the services option.
 */
#define INTERFACE_BAGS 6
JSSymbolBag* printer_interface_bag(JSInterface*, size_t index);
const char* printer_interface_option(size_t index);
/*
 * Add to each machine's interface the symbols of its own that it gives to
 * the machines it spawns, in the option the spawned machine uses them in.
 * Every machine's interface must be built.
 */
void printer_forward_symbols(Printer*);
/*
 * Warn about the machines of this file that machine spawns or invokes and
 * that need options, which nothing supplies to them. Every machine's
 * interface must be built.
 */
void printer_check_interfaces(Printer*, JSMachine*);

/* action.c: values and guards. */
/* Whether a value calls code the machine doesn't own: a function's. */
bool printer_value_calls_out(const Expression*);
/* Whether a value reads the context: a path of it, or a function's. */
bool printer_value_reads_context(const Expression*);
/* Whether guards use the event, or call code the machine doesn't own. A
 * guard that is a path of the context does neither. */
bool printer_guards_take_event(Printer*, TransitionGuard*);
bool printer_guards_call_out(Printer*, TransitionGuard*);

/* is.c: is(state) and is(key, state). */

/* Report each is(...) of machine's guards and view whose key doesn't hold
 * one machine it spawned, or whose state doesn't exist. */
void printer_check_is(Printer*, JSMachine* machine);
/* What is reads the state from, as JavaScript: machine.state, or the
 * kept machine's, read from context (machine.context, or context in a
 * factory before the machine is made): context.tabs?.state. */
const char* printer_is_state(Printer*, const IsExpression* is, const char* context);
/* The test of is, as JavaScript, on state, what printer_is_state gives
 * (or a variable holding it), in machine. negate for !is(...). */
const char* printer_is_test(Printer*, JSMachine* machine, const IsExpression* is, const char* state, bool negate);
/* Whether is, of the machine's own state, is true as the machine starts. */
bool printer_is_initially(JSMachine* machine, const IsExpression* is);

/* view.c */

/*
 * Set up the views of the machines that have one: the names their module
 * variables take, and which states' parts have a place in their view.
 * Before the states' flags are worked out, as a part gives a state enter
 * and exit work.
 */
void printer_prepare_views(Printer*);
/* The function that parses markup, once in a module with any views. */
void printer_print_view_helper(Printer*);
/* A machine's module variables for its templates, before its factory. */
void printer_print_view_templates(Printer*, JSMachine*);
/* The start of a factory: the view cloned, its nodes found, its text,
 * listeners and lists set up, and the functions that make its parts. */
void printer_print_view_setup(Printer*, JSMachine*);
/* After an assign of key, or an append to it: the view shows the change. */
void printer_print_view_assign(Printer*, const char* key, size_t appends);
/* Whether the machine's view shows key as a list of machines. */
bool printer_view_has_list(Printer*, const char* key);
/* The node a list of machines' views end at (its var is the marker's
 * variable), or NULL when the view doesn't show key as a list. */
ViewNode* printer_view_list_end(Printer*, const char* key);
/* After machine.state is set: the bindings to is(state) set again. */
void printer_print_view_state(Printer*);
/* Before a machine handles an event: the bindings to is(key, state) set
 * again, if a kept machine's state has changed since they were. */
void printer_print_view_sync(Printer*);
/* In a state's enter function, its part put in; in its exit function,
 * taken out. */
void printer_print_part_enter(Printer*, JSState*);
void printer_print_part_exit(Printer*, JSState*);
/* The refs argument host functions get after the context and the event,
 * ", refs", when the machine being printed names elements with ref:, else
 * "". */
const char* printer_refs_arg(Printer*);
/* Whether a machine names elements with ref:. */
bool printer_has_refs(const JSMachine*);
/* Whether a name is one the source imports, or an import's alias. */
bool printer_is_imported(Printer*, const char* name);
/* The name of one of the output's own variables: base. An import with the
 * name is renamed instead (printer_import_name). */
const char* printer_free_name(Printer*, const char* base);
/* What the output calls an import: its name, or its alias when the output
 * uses the name for itself. */
const char* printer_import_name(Printer*, const char* name);

/* machine.c */

void printer_print_machine(Printer*, JSMachine*);

/* state.c */

void printer_print_states_table(Printer*, JSMachine*);
void printer_print_state_functions(Printer*, JSState*);
/* The variable for a state's index'th timer: greenTimer, greenTimer2. */
const char* printer_timer_name(Printer*, JSState*, size_t index);

/* transition.c */

/*
 * The body of an event handler: every transition on the event, from
 * transition's link chain, as an if/else chain. owner is the state the
 * transitions are in, and has_event says whether `event` is in scope.
 */
void printer_print_event_handler(Printer*, JSState* owner, TransitionNode* transition, bool has_event);
/* One transition's effect: leaving the source, its actions, entering the
 * target. */
void printer_print_transition(Printer*, JSState* owner, TransitionNode*, bool has_event);
/* A state's immediate transitions, as an if chain. */
void printer_print_immediate_transitions(Printer*, JSState* owner, bool has_event);
/* Enter the target of a transition from owner: a `machine.state =` line
 * or a call to the target's enter function. */
void printer_print_enter_target(Printer*, JSState* owner, Expression* dest, bool has_event);
/* The call that leaves owner, if it has an exit function. */
void printer_print_exit_call(Printer*, JSState* owner, bool has_event);
/* The guards of a transition as a JavaScript condition, on the current line. */
void printer_add_guards(Printer*, TransitionGuard*);
/* Whether a handler (a chain of transitions on one event) uses the event. */
bool printer_handler_takes_event(Printer*, JSState* owner, TransitionNode* first);
/* Whether a state's immediate transitions use the event. */
bool printer_immediate_takes_event(Printer*, JSState*);
/* The name of a compound state's handler function for event: redOnTimer. */
const char* printer_handler_name(Printer*, JSState* owner, const char* event);

/* action.c */

/*
 * The expression an action stands for: the value of its `action name =`
 * binding when it is a named action, else its own expression. NULL, after
 * a warning, for a name with no binding.
 */
Expression* printer_action_expression(Printer*, TransitionAction*);
/* An action as a statement. */
void printer_print_actions(Printer*, TransitionAction*);
/* The context, as the code being printed reads it: the machine's, or a run
 * of assigns' copy. */
const char* printer_context(const Printer*);
/* Whether an action's statement uses the event. */
bool printer_action_takes_event(Printer*, TransitionAction*);
bool printer_actions_take_event(Printer*, TransitionAction*);
/* The assign an action does if it spawns something (assign(key, spawn(x))),
 * else NULL. */
AssignExpression* printer_action_spawn(Printer*, TransitionAction*);
/* The argument a machine of this file is created with by another: its
 * parent, if it uses it, else nothing. */
void printer_add_child_options(Printer*, JSMachine* child);
/*
 * What spawn(x) is in the output, from where the line is up to: the call
 * that creates what x makes, with what its block gives it, and, with
 * start, starts it. An invoke of a machine uses it too.
 */
void printer_add_spawn_call(Printer*, SpawnExpression*, bool start);
/* Whether a spawn's call is printed over several lines: it gives inputs,
 * or symbols the machine it spawns uses. */
bool printer_spawn_is_long(Printer*, SpawnExpression*);
/* Whether the values a spawn gives use the event. */
bool printer_spawn_takes_event(SpawnExpression*);
/* The expression for a delay's length in milliseconds. */
void printer_add_delay_length(Printer*, DelayExpression*);

/* import.c */

/* A `use` line as an import of the values it names. Returns false, having
 * printed nothing, when it only names types. */
bool printer_print_import(Printer*, ImportNode*);

/* dts.c */

/* The .d.ts for the model, which the caller must free(). */
char* printer_print_dts(Printer*);
/* The `use` lines that name types of events, as type imports. Returns
 * whether there were any. */
bool printer_print_type_imports(Printer*, JSBuilder*);
/* A machine's types, and the declaration of its factory. */
void printer_print_machine_types(Printer*, JSBuilder*, JSMachine*);
