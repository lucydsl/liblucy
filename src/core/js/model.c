#include "printer.h"

#include <stdbool.h>
#include <stdio.h>
#include <string.h>

// The states of machine_node, nested in parent (NULL at the top level).
// Nested machines inside the states are built too.
static JSState* build_states(Printer* printer, JSMachine* machine, JSState* parent, MachineNode* machine_node) {
  JSState* first = NULL;
  JSState** tail = &first;
  for(Node* node = machine_node->node.child; node != NULL; node = node->next) {
    if(node->type != NODE_STATE) {
      continue;
    }
    StateNode* state_node = (StateNode*)node;
    JSState* state = ARENA_NEW(printer->arena, JSState);
    state->node = state_node;
    state->machine = machine;
    state->parent = parent;
    state->name = printer_span(printer, state_node->name);
    state->top_final = state_node->final && parent == NULL;
    if(parent == NULL) {
      state->path = state->name;
      state->ident = printer_capitalize(printer, state->name);
      state->var = state->name;
    } else {
      const char* capitalized = printer_capitalize(printer, state->name);
      state->path = printer_concat(printer, printer_concat(printer, parent->path, "."), state->name);
      state->ident = printer_concat(printer, parent->ident, capitalized);
      state->var = printer_concat(printer, parent->var, capitalized);
    }

    for(TransitionNode* t = state_node->delay_transition; t != NULL; t = t->next) {
      state->delay_count++;
    }

    // The first nested machine makes this a compound state. The parser
    // accepts more than one, which XState could not express either.
    for(Node* child = node->child; child != NULL; child = child->next) {
      if(child->type == NODE_MACHINE) {
        state->nested = (MachineNode*)child;
        break;
      }
    }

    *tail = state;
    tail = &state->next;
  }

  // The children can only be built once every top-level machine is known,
  // as invoke(name) may name one; see printer_build_model.
  for(JSState* state = first; state != NULL; state = state->next) {
    if(state->nested != NULL) {
      state->child = build_states(printer, machine, state, state->nested);
    }
  }
  return first;
}

// The state machine_node marks `initial`, or the first state. NULL for a
// machine with no states.
static JSState* find_initial(Printer* printer, JSState* states, MachineNode* machine_node) {
  if(machine_node->has_initial) {
    const char* name = printer_span(printer, machine_node->initial);
    for(JSState* state = states; state != NULL; state = state->next) {
      if(strcmp(state->name, name) == 0) {
        return state;
      }
    }
  }
  return states;
}

static void set_initials(Printer* printer, JSState* states, MachineNode* machine_node, JSMachine* machine) {
  JSState* initial = find_initial(printer, states, machine_node);
  if(machine != NULL) {
    machine->initial = initial;
  }
  for(JSState* state = states; state != NULL; state = state->next) {
    if(state->child != NULL) {
      state->initial = find_initial(printer, state->child, state->nested);
      set_initials(printer, state->child, state->nested, NULL);
    }
  }
}

// Record every `action name = ...` and `guard name = ...` under node.
static void collect_bindings(Printer* printer, Node* node) {
  for(; node != NULL; node = node->next) {
    if(node->type == NODE_ASSIGNMENT) {
      AssignmentNode* assignment = (AssignmentNode*)node;
      str_map_set(printer->bindings, assignment->binding_name, assignment);
    }
    collect_bindings(printer, node->child);
  }
}

JSMachine* printer_find_machine(Printer* printer, const char* name) {
  for(JSMachine* machine = printer->machines; machine != NULL; machine = machine->next) {
    if(machine->name != NULL && strcmp(machine->name, name) == 0) {
      return machine;
    }
  }
  return NULL;
}

static void set_invoke_kind(Printer* printer, JSState* state) {
  InvokeNode* invoke = state->node->invoke;
  if(invoke == NULL || invoke->expr == NULL || invoke->expr->ref == NULL) {
    return;
  }
  Expression* ref = invoke->expr->ref;
  if(ref->type == EXPRESSION_IDENTIFIER) {
    JSMachine* machine = printer_find_machine(printer, ((IdentifierExpression*)ref)->name);
    if(machine != NULL) {
      state->invoke_kind = INVOKE_MACHINE;
      state->invoked = machine;
      return;
    }
  }
  state->invoke_kind = INVOKE_PROMISE;
}

static JSState* find_sibling(JSState* states, const char* name) {
  for(JSState* state = states; state != NULL; state = state->next) {
    if(strcmp(state->name, name) == 0) {
      return state;
    }
  }
  return NULL;
}

// dest, a name or a dotted path (idle.errored), among siblings and then
// down through their children, or NULL.
static JSState* resolve_among(JSState* siblings, Expression* dest) {
  Expression* expression = dest;
  while(true) {
    const char* name;
    Expression* rest = NULL;
    if(expression->type == EXPRESSION_MEMBER) {
      MemberExpression* member = (MemberExpression*)expression;
      name = member->owner;
      rest = member->property;
    } else if(expression->type == EXPRESSION_IDENTIFIER) {
      name = ((IdentifierExpression*)expression)->name;
    } else {
      return NULL;
    }
    JSState* state = find_sibling(siblings, name);
    if(state == NULL || rest == NULL) {
      return state;
    }
    siblings = state->child;
    expression = rest;
  }
}

/*
 * Where a transition from source to dest is resolved: among source's
 * siblings, and if it isn't there, among its parent's, and so on out to
 * the machine's top level, as names are in nested scopes. The nearest
 * wins. *scope_out gets the state the transition leaves: source when the
 * target is its sibling, or the ancestor of source at the target's level.
 */
static JSState* resolve_outward(JSState* source, Expression* dest, JSState** scope_out) {
  for(JSState* level = source; level != NULL; level = level->parent) {
    JSState* siblings = level->parent == NULL ? level->machine->states : level->parent->child;
    JSState* target = resolve_among(siblings, dest);
    if(target != NULL) {
      if(scope_out != NULL) {
        *scope_out = level;
      }
      return target;
    }
  }
  if(scope_out != NULL) {
    *scope_out = source;
  }
  return NULL;
}

JSState* printer_resolve_target(Printer* printer, JSState* source, Expression* dest) {
  (void)printer;
  return resolve_outward(source, dest, NULL);
}

// Whether state is inside ancestor, at any depth (not ancestor itself).
static bool is_inside(const JSState* state, const JSState* ancestor) {
  for(const JSState* above = state->parent; above != NULL; above = above->parent) {
    if(above == ancestor) {
      return true;
    }
  }
  return false;
}

/*
 * The state a transition from source to target stays in, or NULL. A
 * transition to a state inside the one that handles it (`live.b` from
 * `live`) is internal, as SCXML's type="internal" and XState's default
 * are: the handling state isn't left or entered again, only whichever of
 * its children is active is left, and the target entered. Likewise a
 * target written through an ancestor (`live.b` from `live.a`) leaves only
 * what's inside the nearest state that holds both. A transition to the
 * state itself, or to one of its ancestors, leaves it and enters it again.
 */
static JSState* internal_within(JSState* source, JSState* scope, JSState* target) {
  if(target == NULL || !is_inside(target, scope)) {
    return NULL;
  }
  for(JSState* state = source; state != NULL; state = state->parent) {
    if(is_inside(target, state)) {
      return state;
    }
  }
  return NULL;
}

JSState* printer_transition_within(Printer* printer, JSState* source, Expression* dest) {
  (void)printer;
  JSState* scope;
  JSState* target = resolve_outward(source, dest, &scope);
  return internal_within(source, scope, target);
}

JSState* printer_transition_scope(Printer* printer, JSState* source, Expression* dest) {
  (void)printer;
  JSState* scope;
  JSState* target = resolve_outward(source, dest, &scope);
  if(internal_within(source, scope, target) != NULL) {
    return NULL;
  }
  return scope;
}

// dest as text, for a warning about it.
static void add_dest_text(StrBuilder* sb, Expression* dest) {
  while(dest->type == EXPRESSION_MEMBER) {
    MemberExpression* member = (MemberExpression*)dest;
    str_builder_add_str(sb, member->owner);
    str_builder_add_char(sb, '.');
    dest = member->property;
  }
  if(dest->type == EXPRESSION_IDENTIFIER) {
    str_builder_add_str(sb, ((IdentifierExpression*)dest)->name);
  }
}

// Whether entering state does something of its own, beyond entering a
// child: entry actions, timers, an invoke, immediate transitions.
static bool has_own_enter_work(JSState* state) {
  StateNode* node = state->node;
  return node->entry != NULL || state->delay_count > 0 || node->invoke != NULL ||
         node->immediate_transition != NULL;
}

// Check a transition's target. A dotted target, `idle.errored`, is entered
// through the enter functions of each state on the way when one of those
// states has entry work of its own: every state on the way gets one, and
// the ones above the target take the child to enter as a parameter (with
// their initial child as the default, so that child needs an enter
// function too). When none has, the target is entered directly.
static void check_target(Printer* printer, JSState* source, TransitionNode* transition) {
  if(transition->dest == NULL) {
    return;
  }
  JSState* scope;
  JSState* target = resolve_outward(source, transition->dest, &scope);
  if(target == NULL) {
    // Looked for in state's machine and every machine around it. A
    // transition to it couldn't leave or enter anything, so it's an error.
    StrBuilder* sb = str_builder_create();
    str_builder_add_str(sb, "Unknown state [");
    add_dest_text(sb, transition->dest);
    str_builder_add_str(sb, "], the target of a transition in state [");
    str_builder_add_str(sb, source->path);
    str_builder_add_str(sb, "].");
    printer_error_at(printer, transition->dest_start, str_builder_peek(sb));
    str_builder_destroy(sb);
    return;
  }
  // An internal transition stays in within, and leaves and enters only
  // what's inside it.
  JSState* within = internal_within(source, scope, target);
  JSState* stop = within != NULL ? within : scope->parent;
  // A target outside source's level leaves each state on the way out, up
  // to the scope, which can then be left while their timers or invokes
  // are pending.
  for(JSState* state = source->parent; state != NULL && state != stop && scope != source; state = state->parent) {
    state->left_from_inside = true;
    if(state == scope) {
      break;
    }
  }
  bool chain_has_work = false;
  for(JSState* state = target->parent; state != NULL && state != stop; state = state->parent) {
    if(has_own_enter_work(state)) {
      chain_has_work = true;
    }
  }
  if(!chain_has_work) {
    return;
  }
  target->flags |= STATE_NEEDS_ENTER;
  for(JSState* state = target->parent; state != stop; state = state->parent) {
    state->flags |= STATE_NEEDS_ENTER | STATE_ENTER_TAKES_CHILD | STATE_ENTER_TAKES_EVENT;
    if(state->initial != NULL) {
      state->initial->flags |= STATE_NEEDS_ENTER;
    }
  }
}

static void check_targets(Printer* printer, JSState* states) {
  for(JSState* state = states; state != NULL; state = state->next) {
    StateNode* node = state->node;
    for(TransitionNode* t = node->event_transition; t != NULL; t = t->next) {
      check_target(printer, state, t);
    }
    for(TransitionNode* t = node->immediate_transition; t != NULL; t = t->next) {
      check_target(printer, state, t);
    }
    for(TransitionNode* t = node->delay_transition; t != NULL; t = t->next) {
      check_target(printer, state, t);
    }
    if(node->invoke != NULL) {
      for(TransitionNode* t = node->invoke->event_transition; t != NULL; t = t->next) {
        check_target(printer, state, t);
      }
    }
    if(state->top_final && (node->event_transition != NULL || node->immediate_transition != NULL ||
                             node->delay_transition != NULL || node->invoke != NULL)) {
      printer_warn_state(printer, state,
        "State [%s] is final, so its transitions are never taken.\n", state->path);
    }
    check_targets(printer, state->child);
  }
}

JSState* printer_leaf(JSState* state) {
  while(state->initial != NULL) {
    state = state->initial;
  }
  return state;
}

const char* printer_event_name(TransitionNode* transition) {
  Expression* event = transition->event;
  if(event == NULL) {
    return NULL;
  }
  if(event->type == EXPRESSION_ON) {
    return ((OnExpression*)event)->name;
  }
  if(event->type == EXPRESSION_IDENTIFIER) {
    return ((IdentifierExpression*)event)->name;
  }
  return NULL;
}

TransitionNode* printer_find_event_transition_in(TransitionNode* transition, const char* event) {
  for(TransitionNode* t = transition; t != NULL; t = t->next) {
    const char* name = printer_event_name(t);
    if(name != NULL && strcmp(name, event) == 0) {
      return t;
    }
  }
  return NULL;
}

TransitionNode* printer_find_event_transition(JSState* state, const char* event) {
  return printer_find_event_transition_in(state->node->event_transition, event);
}

JSState* printer_find_ancestor_handler(JSState* state, const char* event) {
  for(JSState* ancestor = state->parent; ancestor != NULL; ancestor = ancestor->parent) {
    if(printer_find_event_transition(ancestor, event) != NULL) {
      return ancestor;
    }
  }
  return NULL;
}

// Whether any transition in the list has no target. Such a transition
// runs its actions and stays, so the state's immediate transitions have
// to be looked at again afterwards.
static bool any_targetless(TransitionNode* transition) {
  for(; transition != NULL; transition = transition->next) {
    if(transition->dest == NULL) {
      return true;
    }
  }
  return false;
}

// Whether state can be left by something other than its own timers and
// invoke while they are pending: an event of its own or of a state it is
// nested in, an immediate transition, or a timer of a state it is nested
// in.
static bool can_leave_early(JSState* state) {
  StateNode* node = state->node;
  if(node->event_transition != NULL || node->immediate_transition != NULL || state->left_from_inside) {
    return true;
  }
  for(JSState* ancestor = state->parent; ancestor != NULL; ancestor = ancestor->parent) {
    StateNode* above = ancestor->node;
    if(above->event_transition != NULL || above->immediate_transition != NULL ||
       above->delay_transition != NULL || above->invoke != NULL) {
      return true;
    }
  }
  return false;
}

// Leaving state has to clear its timers when something else can leave it
// while one is pending: another timer, its invoke, or anything else.
static bool timers_need_exit(JSState* state) {
  return state->delay_count > 1 || state->node->invoke != NULL || can_leave_early(state);
}

// Likewise its pending promise.
static bool promise_needs_exit(JSState* state) {
  return state->delay_count > 0 || can_leave_early(state);
}

JSState* printer_enter_point(Printer* printer, JSState* owner, Expression* dest, JSState** target_out) {
  (void)printer;
  // Entered from the level the target was found at, or for an internal
  // transition, from inside the state it stays in.
  JSState* scope;
  JSState* target = resolve_outward(owner, dest, &scope);
  if(target_out != NULL) {
    *target_out = target;
  }
  if(target == NULL) {
    return NULL;
  }
  JSState* within = internal_within(owner, scope, target);
  JSState* level = within != NULL ? within : scope->parent;
  // The state at that level that the target is, or is inside.
  JSState* top = target;
  while(top->parent != level) {
    top = top->parent;
  }
  // A nested target is entered through its ancestors only when they have
  // entry work of their own (see check_target); otherwise directly.
  if(target != top && !(top->flags & STATE_ENTER_TAKES_CHILD)) {
    return target;
  }
  return top;
}

bool printer_enter_takes_event(Printer* printer, JSState* owner, Expression* dest) {
  JSState* point = printer_enter_point(printer, owner, dest, NULL);
  if(point == NULL) {
    return false;
  }
  return (point->flags & STATE_NEEDS_ENTER) && (point->flags & STATE_ENTER_TAKES_EVENT);
}

static bool immediate_takes_event(Printer* printer, JSState* state) {
  for(TransitionNode* t = state->node->immediate_transition; t != NULL; t = t->next) {
    if(printer_transition_takes_event(printer, state, t)) {
      return true;
    }
  }
  return false;
}

bool printer_transition_takes_event(Printer* printer, JSState* owner, TransitionNode* transition) {
  if(printer_guards_take_event(printer, transition->guard) || printer_actions_take_event(printer, transition->action)) {
    return true;
  }
  if(transition->dest != NULL) {
    JSState* scope = printer_transition_scope(printer, owner, transition->dest);
    if(scope != NULL && (scope->flags & STATE_NEEDS_EXIT) && (scope->flags & STATE_EXIT_TAKES_EVENT)) {
      return true;
    }
    JSState* within = scope == NULL ? printer_transition_within(printer, owner, transition->dest) : NULL;
    for(JSState* child = within != NULL ? within->child : NULL; child != NULL; child = child->next) {
      if((child->flags & STATE_NEEDS_EXIT) && (child->flags & STATE_EXIT_TAKES_EVENT)) {
        return true;
      }
    }
    return printer_enter_takes_event(printer, owner, transition->dest);
  }
  return (owner->flags & STATE_NEEDS_ALWAYS) && immediate_takes_event(printer, owner);
}

static bool any_delay_named(JSState* state) {
  for(TransitionNode* t = state->node->delay_transition; t != NULL; t = t->next) {
    if(t->delay != NULL && t->delay->expression != NULL && t->delay->expression->ref != NULL) {
      return true;
    }
  }
  return false;
}

// The flags of state from what it has and from the flags its neighbours
// have so far. Returns true if anything changed.
static bool compute_flags(Printer* printer, JSState* state) {
  StateNode* node = state->node;
  unsigned flags = state->flags;
  TransitionAction* entry = node->entry != NULL ? node->entry->action : NULL;
  TransitionAction* exit = node->exit != NULL ? node->exit->action : NULL;

  if(entry != NULL || state->delay_count > 0 || state->invoke_kind != INVOKE_NONE ||
     node->immediate_transition != NULL || state->part_var != NULL) {
    flags |= STATE_NEEDS_ENTER;
  }
  if(exit != NULL || (state->delay_count > 0 && timers_need_exit(state)) ||
     (state->invoke_kind == INVOKE_PROMISE && promise_needs_exit(state)) ||
     state->invoke_kind == INVOKE_MACHINE || state->part_var != NULL) {
    flags |= STATE_NEEDS_EXIT;
  }
  if(printer_actions_take_event(printer, exit)) {
    flags |= STATE_EXIT_TAKES_EVENT;
  }
  if(node->immediate_transition != NULL &&
     (any_targetless(node->event_transition) || any_targetless(node->delay_transition) ||
       (node->invoke != NULL && any_targetless(node->invoke->event_transition)))) {
    flags |= STATE_NEEDS_ALWAYS;
  }
  for(JSState* child = state->child; child != NULL; child = child->next) {
    if(child->flags & STATE_NEEDS_EXIT) {
      flags |= STATE_NEEDS_EXIT;
      if(child->flags & STATE_EXIT_TAKES_EVENT) {
        flags |= STATE_EXIT_TAKES_EVENT;
      }
    }
  }
  if(state->initial != NULL && (state->initial->flags & STATE_NEEDS_ENTER)) {
    flags |= STATE_NEEDS_ENTER;
    if(state->initial->flags & STATE_ENTER_TAKES_EVENT) {
      flags |= STATE_ENTER_TAKES_EVENT;
    }
  }
  // Set state's own flags before asking about its immediate transitions,
  // whose exit call depends on them.
  bool changed = flags != state->flags;
  state->flags = flags;
  if(printer_actions_take_event(printer, entry) || any_delay_named(state) ||
     state->invoke_kind == INVOKE_PROMISE ||
     (state->invoke_kind == INVOKE_MACHINE && printer_spawn_takes_event(node->invoke->spawn)) ||
     immediate_takes_event(printer, state)) {
    flags |= STATE_ENTER_TAKES_EVENT;
  }
  changed = changed || flags != state->flags;
  state->flags = flags;
  return changed;
}

// Whether an action calls code the machine doesn't own: anything but an
// assign of the event's data.
static bool action_calls_out(Printer* printer, TransitionAction* action) {
  Expression* expression = action->expression;
  if(action->name != NULL) {
    AssignmentNode* binding = str_map_get(printer->bindings, action->name);
    expression = binding != NULL ? binding->value : NULL;
  }
  if(expression == NULL) {
    return false;
  }
  if(expression->type == EXPRESSION_ASSIGN) {
    Expression* value = ((AssignExpression*)expression)->value;
    return value != NULL && printer_value_calls_out(value);
  }
  return true;
}

static bool actions_call_out(Printer* printer, TransitionAction* action) {
  for(; action != NULL; action = action->next) {
    if(action_calls_out(printer, action)) {
      return true;
    }
  }
  return false;
}

static bool transitions_call_out(Printer* printer, TransitionNode* transition) {
  for(; transition != NULL; transition = transition->next) {
    if(printer_guards_call_out(printer, transition->guard) || actions_call_out(printer, transition->action)) {
      return true;
    }
    if(transition->delay != NULL && transition->delay->expression != NULL &&
       transition->delay->expression->ref != NULL) {
      return true;
    }
  }
  return false;
}

static bool states_call_out(Printer* printer, JSState* state) {
  for(; state != NULL; state = state->next) {
    StateNode* node = state->node;
    if(node->invoke != NULL ||
       (node->entry != NULL && actions_call_out(printer, node->entry->action)) ||
       (node->exit != NULL && actions_call_out(printer, node->exit->action)) ||
       transitions_call_out(printer, node->event_transition) ||
       transitions_call_out(printer, node->immediate_transition) ||
       transitions_call_out(printer, node->delay_transition) ||
       states_call_out(printer, state->child)) {
      return true;
    }
  }
  return false;
}

// Set needs_run and run_nests from the timers and invokes of states.
static void find_run_uses(JSMachine* machine, JSState* state) {
  for(; state != NULL; state = state->next) {
    if(state->delay_count > 0) {
      machine->needs_run = true;
    }
    if(state->invoke_kind != INVOKE_NONE) {
      bool done = printer_find_event_transition_in(state->node->invoke->event_transition, "done") != NULL;
      bool error = printer_find_event_transition_in(state->node->invoke->event_transition, "error") != NULL;
      if(state->invoke_kind == INVOKE_PROMISE && (done || error)) {
        machine->needs_run = true;
      } else if(state->invoke_kind == INVOKE_MACHINE && done && state->invoked->has_final) {
        machine->needs_run = true;
        machine->run_nests = true;
      }
    }
    find_run_uses(machine, state->child);
  }
}

static bool compute_all_flags(Printer* printer, JSState* states) {
  bool changed = false;
  for(JSState* state = states; state != NULL; state = state->next) {
    if(state->child != NULL && compute_all_flags(printer, state->child)) {
      changed = true;
    }
    if(compute_flags(printer, state)) {
      changed = true;
    }
  }
  return changed;
}

static void set_invoke_kinds(Printer* printer, JSState* states) {
  for(JSState* state = states; state != NULL; state = state->next) {
    set_invoke_kind(printer, state);
    set_invoke_kinds(printer, state->child);
  }
}

// Names the output always declares, in a factory or in the module: its
// variables and parameters, and its helpers.
static const char* const output_names[] = {
  "listeners", "states", "machine", "notify", "event", "handler", "listener",
  "promise", "data", "error", "child", "actions", "assigns", "context",
  "delays", "guards", "services", "busy", "queue", "run", "parent", "actor",
  "dom", "nodes", "template", "attr", "escape", "render", "hydrate",
  "claimText", "clearRegion", "node", "part", "added", "item", NULL
};

static bool is_import(Printer* printer, const char* name) {
  for(Node* node = printer->program->body; node != NULL; node = node->next) {
    if(node->type != NODE_IMPORT) {
      continue;
    }
    for(Node* child = node->child; child != NULL; child = child->next) {
      if(strcmp(((ImportSpecifierNode*)child)->imported, name) == 0) {
        return true;
      }
    }
  }
  return false;
}

bool printer_is_imported(Printer* printer, const char* name) {
  return is_import(printer, name) || str_set_contains(&printer->import_aliases, name);
}

const char* printer_free_name(Printer* printer, const char* base) {
  (void)printer;
  return base;
}

const char* printer_import_name(Printer* printer, const char* name) {
  const char* alias = str_map_get(printer->import_names, name);
  return alias != NULL ? alias : name;
}

// The names a state's functions and variables have.
static void add_state_names(Printer* printer, StrSet* names, JSState* state) {
  for(; state != NULL; state = state->next) {
    str_set_add(names, printer_concat(printer, "enter", state->ident));
    str_set_add(names, printer_concat(printer, "exit", state->ident));
    str_set_add(names, printer_concat(printer, "always", state->ident));
    str_set_add(names, printer_concat(printer, state->var, "Promise"));
    str_set_add(names, printer_concat(printer, state->var, "Child"));
    for(size_t i = 0; i < state->delay_count; i++) {
      str_set_add(names, printer_timer_name(printer, state, i));
    }
    for(TransitionNode* t = state->node->event_transition; t != NULL; t = t->next) {
      const char* event = printer_event_name(t);
      if(event != NULL) {
        str_set_add(names, printer_handler_name(printer, state, event));
      }
    }
    if(state->part_var != NULL) {
      str_set_add(names, state->part_var);
      str_set_add(names, state->part_make);
      str_set_add(names, state->part_template);
    }
    add_state_names(printer, names, state->child);
  }
}

/*
 * The output's own names never change; an import that has one of them is
 * renamed in the output instead: `import { enterClosed as enterClosed2 }`,
 * with the alias wherever the import is used. So the names the output
 * declares don't depend on what the source imports.
 */
static void name_imports(Printer* printer) {
  StrSet declared;
  str_set_init(&declared, printer->arena);
  for(size_t i = 0; output_names[i] != NULL; i++) {
    str_set_add(&declared, output_names[i]);
  }
  for(JSMachine* machine = printer->machines; machine != NULL; machine = machine->next) {
    str_set_add(&declared, machine->factory);
    if(machine->view != NULL) {
      str_set_add(&declared, machine->view->template_var);
      if(machine->view->refs != NULL) {
        str_set_add(&declared, printer->refs);
      }
    }
    add_state_names(printer, &declared, machine->states);
  }
  // The helper for set:html, only in a module that has one, so that an
  // import called html keeps its name in the others.
  if(printer->needs_html) {
    str_set_add(&declared, printer->html);
  }
  for(Node* node = printer->program->body; node != NULL; node = node->next) {
    if(node->type != NODE_IMPORT) {
      continue;
    }
    for(Node* child = node->child; child != NULL; child = child->next) {
      const char* name = ((ImportSpecifierNode*)child)->imported;
      if(!str_set_contains(&declared, name) || printer_is_type_name(printer, name)) {
        continue;
      }
      const char* alias = name;
      for(unsigned n = 2; str_set_contains(&declared, alias) || is_import(printer, alias) ||
                          str_set_contains(&printer->import_aliases, alias);
        n++) {
        char suffix[16];
        snprintf(suffix, sizeof(suffix), "%u", n);
        alias = printer_concat(printer, name, suffix);
      }
      char* stored = arena_strdup(printer->arena, alias);
      str_map_set(printer->import_names, name, stored);
      str_set_add(&printer->import_aliases, stored);
    }
  }
}

void printer_build_model(Printer* printer) {
  printer->bindings = str_map_create(printer->arena);
  str_set_init(&printer->type_names, printer->arena);
  collect_bindings(printer, printer->program->body);

  JSMachine** tail = &printer->machines;
  for(Node* node = printer->program->body; node != NULL; node = node->next) {
    if(node->type != NODE_MACHINE) {
      continue;
    }
    MachineNode* machine_node = (MachineNode*)node;
    JSMachine* machine = ARENA_NEW(printer->arena, JSMachine);
    str_set_init(&machine->lists, printer->arena);
    machine->node = machine_node;
    if(machine_node->has_name) {
      machine->name = printer_span(printer, machine_node->name);
      machine->factory = printer_concat(printer, "create", printer_capitalize(printer, machine->name));
    } else {
      machine->factory = "createMachine";
    }
    machine->states = build_states(printer, machine, NULL, machine_node);
    set_initials(printer, machine->states, machine_node, machine);
    for(JSState* state = machine->states; state != NULL; state = state->next) {
      if(state->top_final) {
        machine->has_final = true;
      }
    }
    printer_build_events(printer, machine);
    printer_build_inputs(printer, machine);
    *tail = machine;
    tail = &machine->next;
  }

  printer->import_names = str_map_create(printer->arena);
  str_set_init(&printer->import_aliases, printer->arena);
  printer->busy = printer_free_name(printer, "busy");
  printer->queue = printer_free_name(printer, "queue");
  printer->run = printer_free_name(printer, "run");
  printer->parent = printer_free_name(printer, "parent");
  printer->actor = printer_free_name(printer, "actor");
  printer->dom = printer_free_name(printer, "dom");
  printer->nodes = printer_free_name(printer, "nodes");
  printer->template = printer_free_name(printer, "template");
  printer->attr = printer_free_name(printer, "attr");
  printer->escape = printer_free_name(printer, "escape");
  printer->render = printer_free_name(printer, "render");
  printer->hydrate_option = printer_free_name(printer, "hydrate");
  printer->claim_text = printer_free_name(printer, "claimText");
  printer->clear_region = printer_free_name(printer, "clearRegion");
  printer->html = printer_free_name(printer, "html");
  printer->refs = printer_free_name(printer, "refs");
  printer_prepare_views(printer);
  for(JSMachine* machine = printer->machines; machine != NULL; machine = machine->next) {
    set_invoke_kinds(printer, machine->states);
    check_targets(printer, machine->states);
    // The flags depend on each other across states (a state needs an exit
    // function if a child does, entering a target takes the event if its
    // enter function does), so go round until nothing changes. Each round
    // only adds flags, so this ends.
    while(compute_all_flags(printer, machine->states)) {
    }
    machine->queued = states_call_out(printer, machine->states);
    if(machine->queued) {
      machine->needs_run = machine->initial != NULL && (machine->initial->flags & STATE_NEEDS_ENTER);
      find_run_uses(machine, machine->states);
    }
    printer_build_interface(printer, machine);
  }
  printer_forward_symbols(printer);
  name_imports(printer);
  for(JSMachine* machine = printer->machines; machine != NULL; machine = machine->next) {
    printer_check_events(printer, machine);
    printer_check_interfaces(printer, machine);
    printer_check_is(printer, machine);
  }
}
