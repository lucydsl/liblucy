#include "printer.h"

#include <stdbool.h>
#include <string.h>

/*
 * is(state) and is(key, state). The machine's own state is machine.state,
 * a state's path ('live.compiling'); a kept machine's is its state, read
 * through the key, which may hold nothing. A state is tested by its path,
 * and a state with children also by the start of theirs, so that is(live)
 * is true in live.compiling.
 *
 * The checks: the key holds one machine this one spawned (assign(key,
 * spawn(...)), not a list), and the state is one the machine has, when the
 * machine is of this file. A machine from elsewhere can't be checked.
 */

// The machines spawned into a key with assign(key, spawn(...)): the ones
// of this file, and whether any isn't (from use, or a :symbol's).
typedef struct KeptMachines {
  JSMachine** machines;
  size_t count;
  size_t capacity;
  bool unknown;
} KeptMachines;

static KeptMachines* kept_entry(Printer* printer, JSMachine* machine, const char* key) {
  KeptMachines* kept = str_map_get(machine->kept_machines, key);
  if(kept == NULL) {
    kept = ARENA_NEW(printer->arena, KeptMachines);
    str_map_set(machine->kept_machines, key, kept);
  }
  return kept;
}

static void add_kept(Printer* printer, JSMachine* machine, TransitionAction* action) {
  for(; action != NULL; action = action->next) {
    AssignExpression* assign = printer_action_spawn(printer, action);
    if(assign == NULL) {
      continue;
    }
    if(assign->append) {
      str_set_add(&machine->appended, assign->key);
      continue;
    }
    KeptMachines* kept = kept_entry(printer, machine, assign->key);
    Expression* target = ((SpawnExpression*)assign->value)->target;
    JSMachine* found = target->type == EXPRESSION_IDENTIFIER ? printer_find_machine(printer, ((IdentifierExpression*)target)->name) : NULL;
    if(found == NULL) {
      kept->unknown = true;
      continue;
    }
    for(size_t i = 0; i < kept->count; i++) {
      if(kept->machines[i] == found) {
        found = NULL;
        break;
      }
    }
    if(found == NULL) {
      continue;
    }
    if(kept->count == kept->capacity) {
      size_t capacity = kept->capacity == 0 ? 4 : kept->capacity * 2;
      JSMachine** machines = arena_alloc(printer->arena, capacity * sizeof(JSMachine*));
      if(kept->count > 0) {
        memcpy(machines, kept->machines, kept->count * sizeof(JSMachine*));
      }
      kept->machines = machines;
      kept->capacity = capacity;
    }
    kept->machines[kept->count++] = found;
  }
}

static void add_kept_transitions(Printer* printer, JSMachine* machine, TransitionNode* transition) {
  for(; transition != NULL; transition = transition->next) {
    add_kept(printer, machine, transition->action);
  }
}

static void collect_kept(Printer* printer, JSMachine* machine, JSState* state) {
  for(; state != NULL; state = state->next) {
    StateNode* node = state->node;
    if(node->entry != NULL) {
      add_kept(printer, machine, node->entry->action);
    }
    if(node->exit != NULL) {
      add_kept(printer, machine, node->exit->action);
    }
    add_kept_transitions(printer, machine, node->event_transition);
    add_kept_transitions(printer, machine, node->immediate_transition);
    add_kept_transitions(printer, machine, node->delay_transition);
    if(node->invoke != NULL) {
      add_kept_transitions(printer, machine, node->invoke->event_transition);
    }
    collect_kept(printer, machine, state->child);
  }
}

// What the machine keeps in key, or NULL when nothing spawns into it.
static KeptMachines* kept_in(Printer* printer, JSMachine* machine, const char* key) {
  if(machine->kept_machines == NULL) {
    machine->kept_machines = str_map_create(printer->arena);
    str_set_init(&machine->appended, printer->arena);
    collect_kept(printer, machine, machine->states);
  }
  return str_map_get(machine->kept_machines, key);
}

// The state of states, or of the states nested in them, whose path is path.
static JSState* find_state(JSState* state, const char* path) {
  for(; state != NULL; state = state->next) {
    if(strcmp(state->path, path) == 0) {
      return state;
    }
    JSState* found = find_state(state->child, path);
    if(found != NULL) {
      return found;
    }
  }
  return NULL;
}

// A state nested somewhere whose own name is name, or NULL.
static JSState* find_named(JSState* state, const char* name) {
  for(; state != NULL; state = state->next) {
    if(state->parent != NULL && strcmp(state->name, name) == 0) {
      return state;
    }
    JSState* found = find_named(state->child, name);
    if(found != NULL) {
      return found;
    }
  }
  return NULL;
}

// Whether the state is is tested by its path alone: it has no children
// in any machine it can be of, all of them known.
static bool tests_leaf(Printer* printer, JSMachine* machine, const IsExpression* is) {
  if(is->key == NULL) {
    JSState* state = find_state(machine->states, is->state);
    return state == NULL || state->child == NULL;
  }
  KeptMachines* kept = kept_in(printer, machine, is->key);
  if(kept == NULL || kept->unknown) {
    return false;
  }
  for(size_t i = 0; i < kept->count; i++) {
    JSState* state = find_state(kept->machines[i]->states, is->state);
    if(state != NULL && state->child != NULL) {
      return false;
    }
  }
  return true;
}

const char* printer_is_state(Printer* printer, const IsExpression* is, const char* context) {
  if(is->key == NULL) {
    return "machine.state";
  }
  return printer_concat(printer, printer_concat(printer, printer_concat(printer, context, "."), is->key), "?.state");
}

const char* printer_is_test(Printer* printer, JSMachine* machine, const IsExpression* is, const char* state, bool negate) {
  StrBuilder* sb = str_builder_create();
  if(tests_leaf(printer, machine, is)) {
    str_builder_add_format(sb, "%s %s '%s'", state, negate ? "!==" : "===", is->state);
  } else if(is->key == NULL) {
    // The machine's own state is always a string.
    str_builder_add_format(sb, "%s(%s === '%s' || %s.startsWith('%s.'))", negate ? "!" : "", state, is->state, state, is->state);
  } else {
    // A key may hold nothing, or something that isn't a machine.
    str_builder_add_format(sb, "%s(%s === '%s' || !!%s?.startsWith('%s.'))", negate ? "!" : "", state, is->state, state, is->state);
  }
  const char* test = arena_strdup(printer->arena, str_builder_peek(sb));
  str_builder_destroy(sb);
  return test;
}

bool printer_is_initially(JSMachine* machine, const IsExpression* is) {
  if(machine->initial == NULL) {
    return false;
  }
  const char* path = printer_leaf(machine->initial)->path;
  size_t len = strlen(is->state);
  return strncmp(path, is->state, len) == 0 && (path[len] == '\0' || path[len] == '.');
}

/* The checks. */

typedef struct IsCheck {
  Printer* printer;
  JSMachine* machine;
  // What was reported, so it is once each: keys, and key and state.
  StrSet reported;
} IsCheck;

static void report(IsCheck* check, size_t offset, const char* once, const char* message) {
  if(str_set_add(&check->reported, once)) {
    printer_error_at(check->printer, offset, message);
  }
}

static void check_is(IsCheck* check, const IsExpression* is) {
  Printer* printer = check->printer;
  JSMachine* machine = check->machine;
  StrBuilder* sb = str_builder_create();
  if(is->key == NULL) {
    if(find_state(machine->states, is->state) == NULL) {
      JSState* nested = strchr(is->state, '.') == NULL ? find_named(machine->states, is->state) : NULL;
      if(nested != NULL) {
        str_builder_add_format(sb, "Unknown state [%s], which is(%s) tests. A nested state is named by its path from the top: is(%s).",
          is->state, is->state, nested->path);
      } else {
        str_builder_add_format(sb, "Unknown state [%s], which is(%s) tests.", is->state, is->state);
      }
      report(check, is->state_start, printer_concat(printer, " ", is->state), str_builder_peek(sb));
    }
    str_builder_destroy(sb);
    return;
  }
  KeptMachines* kept = kept_in(printer, machine, is->key);
  if(str_set_contains(&machine->appended, is->key)) {
    str_builder_add_format(sb,
      "[%s] holds a list of machines, which has no one state: is takes a key that holds one machine, as assign(key, spawn(...)) keeps it.",
      is->key);
    report(check, is->key_start, is->key, str_builder_peek(sb));
  } else if(kept == NULL) {
    str_builder_add_format(sb,
      "is takes a key that holds a machine this one spawned, but nothing spawns into [%s]. A machine is kept with assign(%s, spawn(...)).",
      is->key, is->key);
    report(check, is->key_start, is->key, str_builder_peek(sb));
  } else if(!kept->unknown) {
    bool found = false;
    for(size_t i = 0; i < kept->count && !found; i++) {
      found = find_state(kept->machines[i]->states, is->state) != NULL;
    }
    if(!found) {
      if(kept->count == 1) {
        str_builder_add_format(sb, "Unknown state [%s], which is(%s, %s) tests: machine [%s], kept in [%s], has no such state.",
          is->state, is->key, is->state, kept->machines[0]->name, is->key);
      } else {
        str_builder_add_format(sb, "Unknown state [%s], which is(%s, %s) tests: none of the machines kept in [%s] has such a state.",
          is->state, is->key, is->state, is->key);
      }
      report(check, is->state_start, printer_concat(printer, printer_concat(printer, is->key, " "), is->state), str_builder_peek(sb));
    }
  }
  str_builder_destroy(sb);
}

static void check_guards(IsCheck* check, TransitionNode* transition) {
  for(; transition != NULL; transition = transition->next) {
    for(TransitionGuard* guard = transition->guard; guard != NULL; guard = guard->next) {
      Expression* ref = guard->expression != NULL ? guard->expression->ref : NULL;
      if(ref != NULL && ref->type == EXPRESSION_NOT) {
        ref = ((NotExpression*)ref)->ref;
      }
      if(ref != NULL && ref->type == EXPRESSION_IS) {
        check_is(check, (IsExpression*)ref);
      }
    }
  }
}

static void check_view(IsCheck* check, const ViewNode* node) {
  for(; node != NULL; node = node->next) {
    if(node->is != NULL) {
      check_is(check, node->is);
    }
    for(const ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
      if(attribute->is != NULL) {
        check_is(check, attribute->is);
      }
    }
    check_view(check, node->child);
  }
}

static void check_states(IsCheck* check, JSState* state) {
  for(; state != NULL; state = state->next) {
    StateNode* node = state->node;
    check_guards(check, node->event_transition);
    check_guards(check, node->immediate_transition);
    check_guards(check, node->delay_transition);
    if(node->invoke != NULL) {
      check_guards(check, node->invoke->event_transition);
    }
    check_view(check, node->part);
    check_states(check, state->child);
  }
}

void printer_check_is(Printer* printer, JSMachine* machine) {
  IsCheck check = { .printer = printer, .machine = machine };
  str_set_init(&check.reported, printer->arena);
  check_states(&check, machine->states);
  if(machine->node->has_view) {
    check_view(&check, machine->node->view);
  }
}
