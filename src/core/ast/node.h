#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdlib.h>

#include "../support/arena.h"

// Node.type: which struct a node is.
typedef enum NodeType {
  NODE_MACHINE,          // MachineNode
  NODE_STATE,            // StateNode
  NODE_TRANSITION,       // TransitionNode
  NODE_IMPORT,           // ImportNode
  NODE_IMPORT_SPECIFIER, // ImportSpecifierNode
  NODE_ASSIGNMENT,       // AssignmentNode
  NODE_INVOKE,           // InvokeNode
  NODE_LOCAL,            // LocalNode
  NODE_EVENT,            // EventNode
  NODE_INPUT,            // InputNode
} NodeType;

// TransitionNode.type.
typedef enum TransitionType {
  TRANSITION_EVENT,     // event => target
  TRANSITION_IMMEDIATE, // => target, taken as soon as the state is entered
  TRANSITION_DELAY,     // delay(...) => target
} TransitionType;

// AssignmentNode.binding_type: `action name = ...` or `guard name = ...`.
typedef enum AssignmentKind {
  ASSIGNMENT_ACTION,
  ASSIGNMENT_GUARD,
} AssignmentKind;

// Expression.type: which struct an expression is.
typedef enum ExpressionType {
  EXPRESSION_ASSIGN,     // AssignExpression
  EXPRESSION_IDENTIFIER, // IdentifierExpression
  EXPRESSION_GUARD,      // GuardExpression
  EXPRESSION_ACTION,     // ActionExpression
  EXPRESSION_DELAY,      // DelayExpression
  EXPRESSION_ON,         // OnExpression
  EXPRESSION_SPAWN,      // SpawnExpression
  EXPRESSION_SEND,       // SendExpression
  EXPRESSION_REMOVE,     // RemoveExpression
  EXPRESSION_SYMBOL,     // SymbolExpression
  EXPRESSION_INVOKE,     // InvokeExpression
  EXPRESSION_MEMBER,     // MemberExpression
  EXPRESSION_LITERAL,    // LiteralExpression
  EXPRESSION_NOT,        // NotExpression
  EXPRESSION_CLEAR,      // ClearExpression
  EXPRESSION_IS,         // IsExpression
} ExpressionType;

// LiteralExpression.kind.
typedef enum LiteralKind {
  LITERAL_STRING, // 'text' or "text"
  LITERAL_NUMBER, // 0, -1, 2.5
  LITERAL_TRUE,
  LITERAL_FALSE,
  LITERAL_NULL,
} LiteralKind;

// LocalNode.key: which of a state's actions a local sets.
typedef enum LocalKind {
  LOCAL_NONE,
  LOCAL_ENTRY, // @entry
  LOCAL_EXIT,  // @exit
} LocalKind;

typedef struct Node {
  NodeType type;
  struct Node* parent;
  struct Node* child;
  struct Node* next;
} Node;

// A stretch of the source: the characters from start up to, but not
// including, end. Names are kept as spans rather than copied.
typedef struct SourceSpan {
  size_t start;
  size_t end;
} SourceSpan;

// What a view is made of: markup, as written in a `view { }` block.
typedef enum ViewNodeType {
  VIEW_ELEMENT, // <tag attributes>children</tag>
  VIEW_TEXT,    // text between tags, its whitespace as JSX keeps it
  VIEW_VALUE,   // {key}: a context key, shown as text or as a list of machines
  VIEW_PART,    // {part(name)}: where a state's view(name) goes
} ViewNodeType;

// The rest of a path after its first name: the .name of {user.name},
// or the .data.done of event.data.done. Each is a property of the one
// before it.
typedef struct PathStep {
  const char* name;
  struct PathStep* next;
} PathStep;

struct IsExpression;

// A piece of a mixed attribute, class="cell cell--{status}": text, as its
// characters (character references decoded), or a key or a path from one,
// shown as text is.
typedef struct AttributePart {
  // The text, or NULL for a binding.
  const char* text;
  const char* key;
  struct PathStep* path;
  struct AttributePart* next;
} AttributePart;

// An attribute of an element: `name="value"`, `name`, one bound to a key
// of the context, `value={name}`, or an event, `on:submit={add}`, which
// sends the Lucy event when the DOM event fires. Names with a colon are
// Lucy's when they start with on:, set: or ref:; any other is HTML's.
typedef struct ViewAttribute {
  const char* name;
  // The value as written, quotes included, or NULL for none.
  const char* value;
  // For name={key}, the key. For a path, name={user.name}, the key it
  // starts from, and the rest of it in path.
  const char* key;
  struct PathStep* path;
  // name={!key}: the key's value negated.
  bool negate;
  // name={is(state)} or name={is(key, state)}: whether the machine, or
  // the one kept in key, is in the state; key is then NULL. negate says
  // !is(...).
  struct IsExpression* is;
  // A quoted value with bindings in it, name="text {key}", as its pieces,
  // in order; value is then NULL. NULL for any other attribute.
  AttributePart* parts;
  // For on:name={event}, the DOM event's name and the Lucy event's.
  const char* dom_event;
  const char* event;
  // set:html={key}: the key (or path) is the element's content, as HTML.
  bool html;
  // For ref:name, the name, which host functions find the element by in
  // their refs. NULL for any other attribute.
  const char* ref;
  // Where the attribute starts in the source, for errors about it.
  size_t start;
  struct ViewAttribute* next;
} ViewAttribute;

typedef struct ViewNode {
  ViewNodeType type;
  // The tag of an element, the key of a value, the name of a part. For a
  // value that is a path, {user.name}, the key it starts from, the rest
  // of it being in path.
  const char* name;
  struct PathStep* path;
  // {!key}: the key's value negated.
  bool negate;
  // {is(state)} or {is(key, state)}, shown as true or false; name is then
  // NULL. negate says {!is(...)}.
  struct IsExpression* is;
  // The text of a text node. For a key shown in a state's part, the
  // printer keeps the name of its text node's variable here, and for a
  // machine kept in a key, the name of the variable holding the machine
  // whose view is shown.
  const char* text;
  ViewAttribute* attributes;
  struct ViewNode* child;
  struct ViewNode* next;
  // The variable the printer finds the node by, if it needs one. Set by
  // the printer.
  const char* var;
  // For a list of machines (or a machine kept in a key) inside a
  // <select value={key}>, the select, whose value is set again when the
  // list changes. Set by the printer.
  struct ViewNode* select;
  // For a list of machines (or a machine kept in a key), that it is in a
  // state's part, which may not be made yet. Set by the printer.
  bool in_part;
  // Where the node starts in the source, for warnings about it.
  size_t start;
} ViewNode;

typedef struct MachineNode {
  Node node;

  // `machine name { ... }`. A machine made of states at the top level of
  // the file has no name.
  bool has_name;
  SourceSpan name;
  // The name of the state marked `initial`, if one is.
  bool has_initial;
  SourceSpan initial;
  // `view { ... }`: the machine's view, the nodes at its top level.
  bool has_view;
  ViewNode* view;
} MachineNode;

typedef struct StateNode {
  Node node;
  SourceSpan name;

  bool final;
  struct LocalNode* entry;
  struct LocalNode* exit;
  struct TransitionNode* event_transition;
  struct TransitionNode* immediate_transition;
  struct TransitionNode* delay_transition;
  struct InvokeNode* invoke;
  // `view(name) { ... }`: a part of the machine's view that is there only
  // while the machine is in this state, put where {part(name)} is.
  const char* part_name;
  ViewNode* part;
} StateNode;

typedef struct TransitionGuard {
  const char* name;
  struct TransitionGuard* next;
  struct GuardExpression* expression;
} TransitionGuard;

typedef struct TransitionAction {
  const char* name;
  struct TransitionAction* next;
  struct Expression* expression;
} TransitionAction;

typedef struct TransitionDelay {
  struct DelayExpression* expression;
} TransitionDelay;

typedef struct TransitionNode {
  Node node;

  TransitionType type;
  struct Expression* event;
  TransitionDelay* delay;

  struct Expression* dest;
  // Where dest starts in the source, for an error about it.
  size_t dest_start;
  TransitionAction* action;
  TransitionGuard* guard;
  struct TransitionNode* next;
  struct TransitionNode* link;
} TransitionNode;

typedef struct LocalNode {
  Node node;
  LocalKind key;
  TransitionAction* action;
} LocalNode;

typedef struct ImportSpecifierNode {
  Node node;

  const char* imported;
} ImportSpecifierNode;

typedef struct ImportNode {
  Node node;

  const char* from;
} ImportNode;

// `event name` or `event name(Type)`, in a machine's block.
typedef struct EventNode {
  Node node;

  const char* name;
  // The type of the event's data, or NULL when it carries none.
  const char* type;
} EventNode;

// `input name` or `input name(Type)`, in a machine's block: a key of the
// machine's context that whoever creates it has to supply.
typedef struct InputNode {
  Node node;

  const char* name;
  // The type of the value, or NULL when none is given.
  const char* type;
  // `input count = 0`: the value it has when its creator doesn't give
  // one, a literal. NULL for an input without a default.
  struct LiteralExpression* fallback;
} InputNode;

typedef struct InvokeNode {
  Node node;
  struct InvokeExpression* expr;
  struct TransitionNode* event_transition;
  // What its block gives a machine it invokes: the inputs and symbols, as
  // in a spawn's block. Its target is the invoke's.
  struct SpawnExpression* spawn;
} InvokeNode;

typedef struct Expression {
  ExpressionType type;
} Expression;

typedef struct IdentifierExpression {
  Expression expression;
  const char* name;
} IdentifierExpression;

typedef struct AssignExpression {
  Expression expression;
  const char* key;
  Expression* value;
  // append(key, spawn(x)): the key holds a list, which the spawned machine
  // is added to. The value is then a SpawnExpression.
  bool append;
  // Where the key is in the source, for an error about it.
  size_t key_start;
} AssignExpression;

// remove(key, value): stop the machine that value refers to and take it
// out of the list the key holds. The value is event.data or context.key.
typedef struct RemoveExpression {
  Expression expression;
  const char* key;
  Expression* value;
} RemoveExpression;

// clear(key): stop every machine in the list the key holds and empty it.
// trim(key, count): keep only the last count of them, stopping the rest.
// stop(key): stop the one machine the key holds and set the key to null.
typedef struct ClearExpression {
  Expression expression;
  const char* key;
  // Where the key is in the source, for an error about it.
  size_t key_start;
  // For trim, the count as written, a whole number above 0. NULL for clear.
  const char* keep;
  // For stop, which takes a key that holds one machine, not a list.
  bool stop;
} ClearExpression;

typedef struct GuardExpression {
  Expression expression;
  Expression* ref;
} GuardExpression;

typedef struct ActionExpression {
  Expression expression;
  Expression* ref;
} ActionExpression;

typedef struct DelayExpression {
  Expression expression;
  int time;
  Expression* ref;
} DelayExpression;

typedef struct OnExpression {
  Expression expression;
  const char* name;
} OnExpression;

// One line of a spawn's block, `name = value`. The value is a reference,
// as is the data of a send: a MemberExpression (event.data, context.key),
// an IdentifierExpression (self, parent, or a function from `use`) or a
// SymbolExpression.
//
// A line `:name = function` gives one of the machine's :symbols instead,
// which is code and never part of its context. Its value is the function
// itself, not a call of it: an IdentifierExpression (a function from
// `use`) or a SymbolExpression (one of the spawning machine's own).
typedef struct SpawnField {
  const char* name;
  Expression* value;
  // The line gives a :symbol, not an input.
  bool symbol;
  struct SpawnField* next;
} SpawnField;

typedef struct SpawnExpression {
  Expression expression;
  Expression* target;
  // The inputs given to what is spawned, in a block after the call.
  SpawnField* fields;
  // each(source, spawn(x) { ... }), in an append: the array to spawn one
  // machine for each element of, a path or a function. In the block,
  // `item` is the element: a MemberExpression whose owner is item. NULL
  // for a spawn of one machine.
  Expression* each;
} SpawnExpression;

typedef struct SendExpression {
  Expression expression;
  const char* actor;
  const char* event;
  // The event's data, a reference as a SpawnField's value is, or NULL to
  // pass on the data of the event being handled.
  Expression* data;
} SendExpression;

typedef struct SymbolExpression {
  Expression expression;
  const char* name;
} SymbolExpression;

typedef struct InvokeExpression {
  Expression expression;
  Expression* ref;
} InvokeExpression;

// A path: event.data, context.key, or deeper, event.data.done or
// context.user.name. owner is event or context, and property the first
// name after it; rest is the names after that, or NULL.
//
// In the block of a spawn in each(...), owner can be item, the element:
// item.message, or item alone, whose property is NULL.
//
// As a target, a.b names a nested state, and is only ever two names.
typedef struct MemberExpression {
  Expression expression;
  const char* owner;
  Expression* property;
  PathStep* rest;
} MemberExpression;

// A value as it is: a string, a number, true, false or null.
typedef struct LiteralExpression {
  Expression expression;
  LiteralKind kind;
  // The literal as written, which is how JavaScript writes it too: a
  // string with its quotes (a string's escapes are JavaScript's), a
  // number's digits.
  const char* text;
  // A string's value, its escapes undone, without the quotes. NULL for
  // the others.
  const char* string;
} LiteralExpression;

// !ref, in a guard: the value of a path negated. ref is a
// MemberExpression, guard(!done) being guard(!context.done), or an
// IsExpression, guard(!is(running)).
typedef struct NotExpression {
  Expression expression;
  Expression* ref;
} NotExpression;

// is(state) or is(key, state): whether the machine is in a state, or the
// machine kept in key (one that assign(key, spawn(...)) fills) is. A
// nested state is its dotted path from the top, live.compiling, and a
// state is in it while in any of its children. In a guard, and in a
// view's binding; !is(...) is a NotExpression around it in a guard.
typedef struct IsExpression {
  Expression expression;
  // The key, or NULL for the machine's own state.
  const char* key;
  // The state's path, as written: running, live.compiling.
  const char* state;
  // Where the key and the state are in the source, for errors.
  size_t key_start;
  size_t state_start;
} IsExpression;

typedef struct AssignmentNode {
  Node node;
  AssignmentKind binding_type;
  const char* binding_name;
  Expression* value;
} AssignmentNode;

/*
 * Every node and expression is allocated from the compile's arena (see
 * arena.h). None is freed on its own: they all go when the compile's arena
 * is destroyed. They come back zeroed, so pointer fields start out NULL
 * and flags start out 0. Strings stored in them (names, keys, paths) are
 * arena strings too, or point into the source.
 */
Node* node_create(Arena*, NodeType, size_t);
TransitionNode* node_create_transition(Arena*);
MachineNode* node_create_machine(Arena*);
StateNode* node_create_state(Arena*);
ImportNode* node_create_import(Arena*);
ImportSpecifierNode* node_create_import_specifier(Arena*, const char*);
AssignmentNode* node_create_assignment(Arena*, AssignmentKind);
InvokeNode* node_create_invoke(Arena*);
EventNode* node_create_event(Arena*);
InputNode* node_create_input(Arena*);
AssignExpression* expression_create_assign(Arena*);
IdentifierExpression* expression_create_identifier(Arena*);
SymbolExpression* expression_create_symbol(Arena*);
GuardExpression* expression_create_guard(Arena*);
ActionExpression* expression_create_action(Arena*);
DelayExpression* expression_create_delay(Arena*);
OnExpression* expression_create_on(Arena*);
SpawnExpression* expression_create_spawn(Arena*);
SendExpression* expression_create_send(Arena*);
RemoveExpression* expression_create_remove(Arena*);
ClearExpression* expression_create_clear(Arena*);
InvokeExpression* expression_create_invoke(Arena*);
MemberExpression* expression_create_member(Arena*);
LiteralExpression* expression_create_literal(Arena*, LiteralKind);
NotExpression* expression_create_not(Arena*);
IsExpression* expression_create_is(Arena*);
LocalNode* node_create_local(Arena*);

TransitionAction* node_create_transition_action(Arena*);

bool node_is_nested_machine(Node*);

void node_append_child(Node*, Node*);
void node_append_sibling(Node*, Node*);

TransitionGuard* node_transition_add_guard(Arena*, TransitionNode*, const char*);
TransitionAction* node_transition_add_action(Arena*, TransitionNode*, const char*);
TransitionDelay* node_transition_set_delay(Arena*, TransitionNode*, DelayExpression*);
void node_local_add_action(LocalNode*, TransitionAction*);

Node* node_find_ancestor(Node*, NodeType);
MachineNode* node_find_machine(Node*);
