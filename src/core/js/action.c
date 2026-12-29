#include "printer.h"

#include <stdbool.h>
#include <string.h>

Expression* printer_action_expression(Printer* printer, TransitionAction* action) {
  if(action->name == NULL) {
    return action->expression;
  }
  AssignmentNode* binding = str_map_get(printer->bindings, action->name);
  if(binding == NULL) {
    printer_warnf(printer, LUCY_STREAM_STDOUT, "Unknown action [%s].\n", action->name);
    return NULL;
  }
  return binding->value;
}

void printer_add_child_options(Printer* printer, JSMachine* child) {
  if(child->interface->takes_parent) {
    js_builder_add_str(printer->jsb, "{ parent: machine }");
  }
}

// The function spawn(x) calls: a machine's factory, an imported function
// or a service. *machine_out gets the machine, when it is one of this
// file's.
static void add_spawn_callee(Printer* printer, SpawnExpression* spawn, JSMachine** machine_out) {
  JSBuilder* jsb = printer->jsb;
  Expression* target = spawn->target;
  *machine_out = NULL;
  if(target->type == EXPRESSION_IDENTIFIER) {
    const char* name = ((IdentifierExpression*)target)->name;
    *machine_out = printer_find_machine(printer, name);
    js_builder_add_str(jsb, *machine_out != NULL ? (*machine_out)->factory : printer_import_name(printer, name));
  } else if(target->type == EXPRESSION_SYMBOL) {
    js_builder_add_format(jsb, "services.%s", ((SymbolExpression*)target)->name);
  }
}

// A path: machine.context.user?.name, event.data?.done. Each name after
// the first may not be there, so it is read with ?., and a path that
// isn't there is undefined.
static void add_path(Printer* printer, const char* context, MemberExpression* member) {
  JSBuilder* jsb = printer->jsb;
  if(strcmp(member->owner, "item") == 0) {
    // The element of an each, in the function its machines are made in.
    js_builder_add_str(jsb, "item");
    if(member->property != NULL) {
      js_builder_add_format(jsb, ".%s", ((IdentifierExpression*)member->property)->name);
    }
  } else if(strcmp(member->owner, "context") == 0) {
    js_builder_add_format(jsb, "%s.%s", context, ((IdentifierExpression*)member->property)->name);
  } else {
    js_builder_add_format(jsb, "event.%s", ((IdentifierExpression*)member->property)->name);
  }
  for(PathStep* step = member->rest; step != NULL; step = step->next) {
    js_builder_add_format(jsb, "?.%s", step->name);
  }
}

// A value: a literal, a path, self, parent, or a function called with
// the context and the event.
static void add_value(Printer* printer, Expression* value) {
  JSBuilder* jsb = printer->jsb;
  if(value->type == EXPRESSION_LITERAL) {
    js_builder_add_str(jsb, ((LiteralExpression*)value)->text);
  } else if(value->type == EXPRESSION_MEMBER) {
    add_path(printer, printer_context(printer), (MemberExpression*)value);
  } else if(value->type == EXPRESSION_IDENTIFIER) {
    const char* name = ((IdentifierExpression*)value)->name;
    if(strcmp(name, "self") == 0) {
      js_builder_add_str(jsb, "machine");
    } else if(strcmp(name, "parent") == 0) {
      js_builder_add_str(jsb, printer->parent);
    } else {
      js_builder_add_format(jsb, "%s(%s, event%s)", printer_import_name(printer, name), printer_context(printer), printer_refs_arg(printer));
    }
  } else if(value->type == EXPRESSION_SYMBOL) {
    js_builder_add_format(jsb, "assigns.%s(%s, event%s)", ((SymbolExpression*)value)->name, printer_context(printer), printer_refs_arg(printer));
  }
}

// Whether a value is self, or parent.
static bool is_actor(const Expression* value, const char* name) {
  return value->type == EXPRESSION_IDENTIFIER && strcmp(((const IdentifierExpression*)value)->name, name) == 0;
}

// Whether a value uses the event: all but literals, paths of the context,
// self and parent.
static bool value_takes_event(Expression* value) {
  if(value->type == EXPRESSION_LITERAL) {
    return false;
  }
  if(value->type == EXPRESSION_MEMBER) {
    return strcmp(((MemberExpression*)value)->owner, "event") == 0;
  }
  if(value->type == EXPRESSION_IDENTIFIER) {
    return !is_actor(value, "self") && !is_actor(value, "parent");
  }
  return true;
}

bool printer_value_calls_out(const Expression* value) {
  if(value->type == EXPRESSION_LITERAL || value->type == EXPRESSION_MEMBER) {
    return false;
  }
  return !is_actor(value, "self") && !is_actor(value, "parent");
}

bool printer_value_reads_context(const Expression* value) {
  if(value->type == EXPRESSION_LITERAL) {
    return false;
  }
  if(value->type == EXPRESSION_MEMBER) {
    return strcmp(((const MemberExpression*)value)->owner, "context") == 0;
  }
  return !is_actor(value, "self") && !is_actor(value, "parent");
}

bool printer_spawn_takes_event(SpawnExpression* spawn) {
  for(SpawnField* field = spawn->fields; field != NULL; field = field->next) {
    // A symbol's function is handed over, not called.
    if(!field->symbol && value_takes_event(field->value)) {
      return true;
    }
  }
  return false;
}

static bool gives_inputs(const SpawnExpression* spawn) {
  for(const SpawnField* field = spawn->fields; field != NULL; field = field->next) {
    if(!field->symbol) {
      return true;
    }
  }
  return false;
}

// Whether machine, which a spawn spawns, has the symbol a field gives in
// the option with this name. The services option holds two of an
// interface's bags.
static bool option_has(JSMachine* machine, const char* option, const SpawnField* field) {
  if(machine == NULL || !field->symbol) {
    return false;
  }
  for(size_t i = 0; i < INTERFACE_BAGS; i++) {
    if(strcmp(printer_interface_option(i), option) == 0 &&
       str_map_get(printer_interface_bag(machine->interface, i)->by_name, field->name) != NULL) {
      return true;
    }
  }
  return false;
}

static bool gives_option(JSMachine* machine, const SpawnExpression* spawn, const char* option) {
  for(const SpawnField* field = spawn->fields; field != NULL; field = field->next) {
    if(option_has(machine, option, field)) {
      return true;
    }
  }
  return false;
}

// The options a machine can be given symbols in, in the order printed.
static const char* const spawn_options[] = { "actions", "assigns", "delays", "guards", "services", NULL };

static JSMachine* spawned_machine(Printer* printer, SpawnExpression* spawn) {
  if(spawn->target->type != EXPRESSION_IDENTIFIER) {
    return NULL;
  }
  return printer_find_machine(printer, ((IdentifierExpression*)spawn->target)->name);
}

bool printer_spawn_is_long(Printer* printer, SpawnExpression* spawn) {
  if(gives_inputs(spawn)) {
    return true;
  }
  JSMachine* machine = spawned_machine(printer, spawn);
  for(size_t i = 0; spawn_options[i] != NULL; i++) {
    if(gives_option(machine, spawn, spawn_options[i])) {
      return true;
    }
  }
  return false;
}

// What spawn(x) is in the output, from where the line is up to: the call
// that creates what x makes and starts it. A machine of this file is given
// its parent if it uses it. What anything else does with it isn't known,
// so it always is.
//
// With a block it is over several lines: the inputs, which are the context
// the machine starts with, and the symbols, each in the option that the
// machine has it in (which only a machine of this file is known to have).
void printer_add_spawn_call(Printer* printer, SpawnExpression* spawn, bool start) {
  JSBuilder* jsb = printer->jsb;
  JSMachine* machine = NULL;
  add_spawn_callee(printer, spawn, &machine);
  bool with_parent = machine == NULL || machine->interface->takes_parent;

  if(!printer_spawn_is_long(printer, spawn)) {
    js_builder_add_str(jsb, with_parent ? "({ parent: machine })" : "()");
    js_builder_add_str(jsb, start ? ".start()" : "");
    return;
  }

  // How many parts follow the one being printed, for the commas.
  size_t parts = 0;
  if(gives_inputs(spawn)) {
    parts++;
  }
  if(with_parent) {
    parts++;
  }
  for(size_t i = 0; spawn_options[i] != NULL; i++) {
    if(gives_option(machine, spawn, spawn_options[i])) {
      parts++;
    }
  }

  js_builder_add_str(jsb, "({\n");
  jsb->depth++;
  if(gives_inputs(spawn)) {
    js_builder_open(jsb, "context: {");
    const SpawnField* last = NULL;
    for(const SpawnField* field = spawn->fields; field != NULL; field = field->next) {
      if(!field->symbol) {
        last = field;
      }
    }
    for(SpawnField* field = spawn->fields; field != NULL; field = field->next) {
      if(field->symbol) {
        continue;
      }
      js_builder_add_indent(jsb);
      js_builder_add_format(jsb, "%s: ", field->name);
      add_value(printer, field->value);
      js_builder_add_str(jsb, field != last ? ",\n" : "\n");
    }
    js_builder_close(jsb, "}%s", --parts > 0 ? "," : "");
  }
  for(size_t i = 0; spawn_options[i] != NULL; i++) {
    const char* option = spawn_options[i];
    if(!gives_option(machine, spawn, option)) {
      continue;
    }
    js_builder_open(jsb, "%s: {", option);
    const SpawnField* last = NULL;
    for(const SpawnField* field = spawn->fields; field != NULL; field = field->next) {
      if(option_has(machine, option, field)) {
        last = field;
      }
    }
    for(const SpawnField* field = spawn->fields; field != NULL; field = field->next) {
      if(!option_has(machine, option, field)) {
        continue;
      }
      const char* comma = field != last ? "," : "";
      if(field->value->type == EXPRESSION_SYMBOL) {
        // One of this machine's own, which it has in the same option.
        js_builder_line(jsb, "%s: %s.%s%s", field->name, option, ((SymbolExpression*)field->value)->name, comma);
      } else {
        const char* function = printer_import_name(printer, ((IdentifierExpression*)field->value)->name);
        if(strcmp(function, field->name) == 0) {
          js_builder_line(jsb, "%s%s", function, comma);
        } else {
          js_builder_line(jsb, "%s: %s%s", field->name, function, comma);
        }
      }
    }
    js_builder_close(jsb, "}%s", --parts > 0 ? "," : "");
  }
  if(with_parent) {
    js_builder_line(jsb, "parent: machine");
  }
  jsb->depth--;
  js_builder_add_indent(jsb);
  js_builder_add_str(jsb, start ? "}).start()" : "})");
}

// assign(key, spawn(x)): the machine is kept in the context, in place of
// what the key held. append(key, spawn(x)): it is added to the list the
// key holds. Either goes into the run's copy of the context.
static void print_spawn(Printer* printer, AssignExpression* assign, SpawnExpression* spawn) {
  JSBuilder* jsb = printer->jsb;
  if(assign->append) {
    js_builder_open(jsb, "context.%s = [", assign->key);
    // There need be no list yet.
    js_builder_line(jsb, "...(context.%s ?? []),", assign->key);
    js_builder_add_indent(jsb);
    printer_add_spawn_call(printer, spawn, true);
    js_builder_add_str(jsb, "\n");
    js_builder_close(jsb, "];");
    return;
  }

  // The key may hold what an earlier spawn put there.
  js_builder_line(jsb, "context.%s?.stop();", assign->key);
  js_builder_add_indent(jsb);
  js_builder_add_format(jsb, "context.%s = ", assign->key);
  printer_add_spawn_call(printer, spawn, true);
  js_builder_add_str(jsb, ";\n");
}

// remove(key, value): the machine is stopped and taken out of the list,
// if it is in it.
static void print_remove(Printer* printer, RemoveExpression* remove) {
  JSBuilder* jsb = printer->jsb;
  js_builder_add_indent(jsb);
  js_builder_add_format(jsb, "if(machine.context.%s?.includes(", remove->key);
  add_value(printer, remove->value);
  js_builder_add_str(jsb, ")) {\n");
  jsb->depth++;
  js_builder_add_indent(jsb);
  add_value(printer, remove->value);
  js_builder_add_str(jsb, ".stop();\n");
  js_builder_add_indent(jsb);
  js_builder_add_format(jsb, "machine.context = { ...machine.context, %s: machine.context.%s.filter(%s => %s !== ",
    remove->key, remove->key, printer->actor, printer->actor);
  add_value(printer, remove->value);
  js_builder_add_str(jsb, ") };\n");
  if(printer_view_has_list(printer, remove->key)) {
    // One machine was taken out, so its view goes.
    js_builder_add_indent(jsb);
    js_builder_add_str(jsb, "for(const node of ");
    add_value(printer, remove->value);
    js_builder_add_format(jsb, ".%s) {\n", printer->nodes);
    jsb->depth++;
    js_builder_line(jsb, "node.remove();");
    js_builder_close(jsb, "}");
  }
  // What else of the view shows the list, through a path of it.
  printer_print_view_assign(printer, remove->key, 0);
  js_builder_close(jsb, "}");
}

// The nodes of the machine actor names leave the view, if it shows the
// list key.
static void print_take_out(Printer* printer, const char* key, const char* actor) {
  if(!printer_view_has_list(printer, key)) {
    return;
  }
  JSBuilder* jsb = printer->jsb;
  js_builder_open(jsb, "for(const node of %s.%s) {", actor, printer->nodes);
  js_builder_line(jsb, "node.remove();");
  js_builder_close(jsb, "}");
}

// clear(key): every machine in the list is stopped and its view taken
// out, and the list is empty. stop(key): the one machine is stopped. trim(key, count): the same for all but the
// last count, if there are more.
static void print_clear(Printer* printer, ClearExpression* clear) {
  JSBuilder* jsb = printer->jsb;
  const char* actor = printer->actor;
  if(clear->stop) {
    // stop(key): the machine the key holds, if any, is stopped, and the
    // key holds nothing.
    js_builder_line(jsb, "machine.context.%s?.stop();", clear->key);
    js_builder_line(jsb, "machine.context = { ...machine.context, %s: null };", clear->key);
    // What of the view shows the key, through a path of it.
    printer_print_view_assign(printer, clear->key, 0);
    return;
  }
  if(clear->keep == NULL) {
    js_builder_open(jsb, "for(const %s of machine.context.%s ?? []) {", actor, clear->key);
    js_builder_line(jsb, "%s.stop();", actor);
    print_take_out(printer, clear->key, actor);
    js_builder_close(jsb, "}");
    js_builder_line(jsb, "machine.context = { ...machine.context, %s: [] };", clear->key);
    printer_print_view_assign(printer, clear->key, 0);
    return;
  }
  js_builder_open(jsb, "if(machine.context.%s?.length > %s) {", clear->key, clear->keep);
  js_builder_open(jsb, "for(const %s of machine.context.%s.slice(0, -%s)) {", actor, clear->key, clear->keep);
  js_builder_line(jsb, "%s.stop();", actor);
  print_take_out(printer, clear->key, actor);
  js_builder_close(jsb, "}");
  js_builder_line(jsb, "machine.context = { ...machine.context, %s: machine.context.%s.slice(-%s) };", clear->key, clear->key,
    clear->keep);
  printer_print_view_assign(printer, clear->key, 0);
  js_builder_close(jsb, "}");
}

// append(key, each(source, spawn(x))): a machine for each element of the
// array, made and started in order, added to the end of the list, and
// their views to the end of the view's.
static void add_each_call(Printer* printer, SpawnExpression* spawn) {
  JSBuilder* jsb = printer->jsb;
  js_builder_add_str(jsb, "(");
  add_value(printer, spawn->each);
  js_builder_add_str(jsb, " ?? []).map(item => ");
  printer_add_spawn_call(printer, spawn, true);
  js_builder_add_str(jsb, ")");
}

static void print_each(Printer* printer, AssignExpression* assign, SpawnExpression* spawn) {
  JSBuilder* jsb = printer->jsb;
  ViewNode* end = printer_view_list_end(printer, assign->key);
  if(end == NULL) {
    // No view to add them to: an append's shape, with them all.
    js_builder_open(jsb, "machine.context = {");
    js_builder_line(jsb, "...machine.context,");
    js_builder_open(jsb, "%s: [", assign->key);
    // There need be no list yet.
    js_builder_line(jsb, "...(machine.context.%s ?? []),", assign->key);
    js_builder_add_indent(jsb);
    js_builder_add_str(jsb, "...");
    add_each_call(printer, spawn);
    js_builder_add_str(jsb, "\n");
    js_builder_close(jsb, "]");
    js_builder_close(jsb, "};");
    // What of the view shows the list, through a path of it.
    printer_print_view_assign(printer, assign->key, 0);
    return;
  }
  // They are kept, to add their views.
  js_builder_open(jsb, "{");
  js_builder_add_indent(jsb);
  js_builder_add_str(jsb, "const added = ");
  add_each_call(printer, spawn);
  js_builder_add_str(jsb, ";\n");
  // There need be no list yet.
  js_builder_line(jsb, "machine.context = { ...machine.context, %s: [...(machine.context.%s ?? []), ...added] };", assign->key,
    assign->key);
  // A list in a part that isn't made yet is put in when it is.
  if(end->in_part) {
    js_builder_open(jsb, "if(%s) {", end->var);
  }
  js_builder_open(jsb, "for(const %s of added) {", printer->actor);
  js_builder_line(jsb, "%s.before(...%s.%s);", end->var, printer->actor, printer->nodes);
  js_builder_close(jsb, "}");
  if(end->in_part) {
    js_builder_close(jsb, "}");
  }
  // What else of the view shows the list, through a path of it.
  printer_print_view_assign(printer, assign->key, 0);
  js_builder_close(jsb, "}");
}

// One assign of a run, into the run's copy of the context.
static void print_assign(Printer* printer, AssignExpression* assign) {
  JSBuilder* jsb = printer->jsb;
  Expression* value = assign->value;
  if(value != NULL && value->type == EXPRESSION_SPAWN) {
    print_spawn(printer, assign, (SpawnExpression*)value);
    return;
  }
  js_builder_add_indent(jsb);
  js_builder_add_format(jsb, "context.%s = ", assign->key);
  if(value == NULL) {
    js_builder_add_str(jsb, "event.data");
  } else {
    add_value(printer, value);
  }
  js_builder_add_str(jsb, ";\n");
}

const char* printer_context(const Printer* printer) {
  return printer->in_assigns ? "context" : "machine.context";
}

static void print_spawn_alone(Printer* printer, AssignExpression* assign, SpawnExpression* spawn) {
  JSBuilder* jsb = printer->jsb;
  if(assign->append) {
    js_builder_open(jsb, "machine.context = {");
    js_builder_line(jsb, "...machine.context,");
    js_builder_open(jsb, "%s: [", assign->key);
    // There need be no list yet.
    js_builder_line(jsb, "...(machine.context.%s ?? []),", assign->key);
    js_builder_add_indent(jsb);
    printer_add_spawn_call(printer, spawn, true);
    js_builder_add_str(jsb, "\n");
    js_builder_close(jsb, "]");
    js_builder_close(jsb, "};");
    return;
  }

  // The key may hold what an earlier spawn put there.
  js_builder_line(jsb, "machine.context.%s?.stop();", assign->key);
  if(!printer_spawn_is_long(printer, spawn)) {
    js_builder_add_indent(jsb);
    js_builder_add_format(jsb, "machine.context = { ...machine.context, %s: ", assign->key);
    printer_add_spawn_call(printer, spawn, true);
    js_builder_add_str(jsb, " };\n");
    return;
  }
  js_builder_open(jsb, "machine.context = {");
  js_builder_line(jsb, "...machine.context,");
  js_builder_add_indent(jsb);
  js_builder_add_format(jsb, "%s: ", assign->key);
  printer_add_spawn_call(printer, spawn, true);
  js_builder_add_str(jsb, "\n");
  js_builder_close(jsb, "};");
}

// An assign on its own, not in a run: one copy of the context, inline.
static void print_assign_alone(Printer* printer, AssignExpression* assign) {
  JSBuilder* jsb = printer->jsb;
  Expression* value = assign->value;
  if(value != NULL && value->type == EXPRESSION_SPAWN) {
    print_spawn_alone(printer, assign, (SpawnExpression*)value);
    printer_print_view_assign(printer, assign->key, assign->append ? 1 : 0);
    return;
  }
  js_builder_add_indent(jsb);
  js_builder_add_format(jsb, "machine.context = { ...machine.context, %s: ", assign->key);
  if(value == NULL) {
    js_builder_add_str(jsb, "event.data");
  } else {
    add_value(printer, value);
  }
  js_builder_add_str(jsb, " };\n");
  // A view that shows the key shows the change, before anything after
  // the assign in the transition.
  printer_print_view_assign(printer, assign->key, 0);
}

// Whether an assign is an append of each(...), which is printed on its
// own, never in a run: it adds a number of machines known only when it
// runs.
static bool is_each(const AssignExpression* assign) {
  return assign->value != NULL && assign->value->type == EXPRESSION_SPAWN && ((SpawnExpression*)assign->value)->each != NULL;
}

// The assign an action is, if it can be part of a run.
static AssignExpression* action_assign(Printer* printer, TransitionAction* action) {
  Expression* expression = printer_action_expression(printer, action);
  if(expression == NULL || expression->type != EXPRESSION_ASSIGN || is_each((AssignExpression*)expression)) {
    return NULL;
  }
  return (AssignExpression*)expression;
}

/*
 * A run of two or more assigns, up to the first action that isn't one
 * (one on its own is inline, print_assign_alone). The context is
 * copied once, into a block's own `context`, which is filled in order, so
 * that each assign's function sees the ones before it, and is the
 * machine's only at the end: if one throws, none of the run's assigns
 * happened. The context the machine had is never changed. Then the view
 * shows the keys the run changed, each once, before anything after it.
 */
static TransitionAction* print_assigns(Printer* printer, TransitionAction* action) {
  JSBuilder* jsb = printer->jsb;
  if(action->next == NULL || action_assign(printer, action->next) == NULL) {
    print_assign_alone(printer, action_assign(printer, action));
    return action->next;
  }
  // A run that reads nothing it writes (the event's data, literals, self
  // and parent), so that no assign sees another, is one object, inline.
  bool data_only = true;
  TransitionAction* end = action;
  for(; end != NULL && action_assign(printer, end) != NULL; end = end->next) {
    Expression* value = action_assign(printer, end)->value;
    if(value != NULL && (value->type == EXPRESSION_SPAWN || printer_value_reads_context(value))) {
      data_only = false;
    }
  }
  if(data_only) {
    js_builder_add_indent(jsb);
    js_builder_add_str(jsb, "machine.context = { ...machine.context");
    for(TransitionAction* a = action; a != end; a = a->next) {
      AssignExpression* assign = action_assign(printer, a);
      js_builder_add_format(jsb, ", %s: ", assign->key);
      if(assign->value == NULL) {
        js_builder_add_str(jsb, "event.data");
      } else {
        add_value(printer, assign->value);
      }
    }
    js_builder_add_str(jsb, " };\n");
    StrSet once;
    str_set_init(&once, printer->arena);
    printer->view_once = &once;
    for(TransitionAction* a = action; a != end; a = a->next) {
      const char* key = action_assign(printer, a)->key;
      bool earlier = false;
      for(TransitionAction* b = action; b != a; b = b->next) {
        if(strcmp(action_assign(printer, b)->key, key) == 0) {
          earlier = true;
        }
      }
      if(!earlier) {
        printer_print_view_assign(printer, key, 0);
      }
    }
    printer->view_once = NULL;
    return end;
  }
  js_builder_open(jsb, "{");
  js_builder_line(jsb, "const context = { ...machine.context };");
  printer->in_assigns = true;
  TransitionAction* first = action;
  for(; action != NULL; action = action->next) {
    AssignExpression* assign = action_assign(printer, action);
    if(assign == NULL) {
      break;
    }
    print_assign(printer, assign);
  }
  printer->in_assigns = false;
  js_builder_line(jsb, "machine.context = context;");
  js_builder_close(jsb, "}");
  StrSet once;
  str_set_init(&once, printer->arena);
  printer->view_once = &once;
  for(TransitionAction* a = first; a != action; a = a->next) {
    const char* key = action_assign(printer, a)->key;
    // Each key once, where the run first assigns it.
    bool earlier = false;
    for(TransitionAction* b = first; b != a; b = b->next) {
      if(strcmp(action_assign(printer, b)->key, key) == 0) {
        earlier = true;
      }
    }
    if(earlier) {
      continue;
    }
    // A list shows the machines the run appended, at its end.
    size_t appends = 0;
    for(TransitionAction* b = a; b != action; b = b->next) {
      AssignExpression* other = action_assign(printer, b);
      if(other->append && strcmp(other->key, key) == 0) {
        appends++;
      }
    }
    printer_print_view_assign(printer, key, appends);
  }
  printer->view_once = NULL;
  return action;
}

// send(key, event) to a key that holds a list: the event goes to each
// machine in it, in order. A list is replaced, never changed, so the loop
// goes over the list as it was when the send ran: a machine removed or
// appended meanwhile (by a parent that handles a reply at once, say) is
// neither skipped nor sent to twice. Data that calls a function is
// worked out once, so every machine gets the same.
static void print_send_list(Printer* printer, SendExpression* send) {
  JSBuilder* jsb = printer->jsb;
  const char* actor = printer->actor;
  bool once = send->data != NULL && printer_value_calls_out(send->data);
  if(once) {
    js_builder_open(jsb, "{");
    js_builder_add_indent(jsb);
    js_builder_add_str(jsb, "const data = ");
    add_value(printer, send->data);
    js_builder_add_str(jsb, ";\n");
  }
  js_builder_open(jsb, "for(const %s of machine.context.%s ?? []) {", actor, send->actor);
  js_builder_add_indent(jsb);
  js_builder_add_format(jsb, "%s.send({ type: '%s', data", actor, send->event);
  if(!once) {
    js_builder_add_str(jsb, ": ");
    if(send->data != NULL) {
      add_value(printer, send->data);
    } else {
      js_builder_add_str(jsb, "event.data");
    }
  }
  js_builder_add_str(jsb, " });\n");
  js_builder_close(jsb, "}");
  if(once) {
    js_builder_close(jsb, "}");
  }
}

static void print_send(Printer* printer, SendExpression* send) {
  JSBuilder* jsb = printer->jsb;
  if(send->actor != NULL && str_set_contains(&printer->machine->lists, send->actor)) {
    print_send_list(printer, send);
    return;
  }
  js_builder_add_indent(jsb);
  if(send->actor != NULL && strcmp(send->actor, "parent") == 0) {
    // A machine nothing created has no parent to tell.
    js_builder_add_format(jsb, "%s?.send({ type: '%s', data: ", printer->parent, send->event);
  } else {
    js_builder_add_format(jsb, "machine.context.%s.send({ type: '%s', data: ", send->actor, send->event);
  }
  // The data it names, or else that of the event being handled.
  if(send->data != NULL) {
    add_value(printer, send->data);
  } else {
    js_builder_add_str(jsb, "event.data");
  }
  js_builder_add_str(jsb, " });\n");
}

// A call of a function given as an identifier (imported) or a symbol
// (from the options bag named by bag).
static void print_call(Printer* printer, Expression* ref, const char* bag) {
  if(ref->type == EXPRESSION_IDENTIFIER) {
    js_builder_line(printer->jsb, "%s(machine.context, event%s);", printer_import_name(printer, ((IdentifierExpression*)ref)->name), printer_refs_arg(printer));
  } else if(ref->type == EXPRESSION_SYMBOL) {
    js_builder_line(printer->jsb, "%s.%s(machine.context, event%s);", bag, ((SymbolExpression*)ref)->name, printer_refs_arg(printer));
  }
}

static void print_action(Printer* printer, Expression* expression) {
  switch(expression->type) {
    case EXPRESSION_SEND: {
      print_send(printer, (SendExpression*)expression);
      break;
    }
    case EXPRESSION_REMOVE: {
      print_remove(printer, (RemoveExpression*)expression);
      break;
    }
    case EXPRESSION_CLEAR: {
      print_clear(printer, (ClearExpression*)expression);
      break;
    }
    case EXPRESSION_ASSIGN: {
      // An append of each(...); every other assign is printed in a run.
      AssignExpression* assign = (AssignExpression*)expression;
      print_each(printer, assign, (SpawnExpression*)assign->value);
      break;
    }
    case EXPRESSION_ACTION: {
      print_call(printer, ((ActionExpression*)expression)->ref, "actions");
      break;
    }
    case EXPRESSION_IDENTIFIER:
    case EXPRESSION_SYMBOL: {
      print_call(printer, expression, "actions");
      break;
    }
    default: {
      printer_warn(printer, LUCY_STREAM_STDOUT, "This type of expression is not currently supported.\n");
      break;
    }
  }
}

void printer_print_actions(Printer* printer, TransitionAction* action) {
  while(action != NULL) {
    if(action_assign(printer, action) != NULL) {
      action = print_assigns(printer, action);
      continue;
    }
    Expression* expression = printer_action_expression(printer, action);
    if(expression != NULL) {
      print_action(printer, expression);
    }
    action = action->next;
  }
}

bool printer_action_takes_event(Printer* printer, TransitionAction* action) {
  Expression* expression = printer_action_expression(printer, action);
  if(expression == NULL) {
    return false;
  }
  // Everything is called with the event, except a spawn, which only has a
  // use for it in the values it gives.
  if(expression->type == EXPRESSION_ASSIGN) {
    AssignExpression* assign = (AssignExpression*)expression;
    if(assign->value != NULL && assign->value->type == EXPRESSION_SPAWN) {
      SpawnExpression* spawn = (SpawnExpression*)assign->value;
      return printer_spawn_takes_event(spawn) || (spawn->each != NULL && value_takes_event(spawn->each));
    }
    return assign->value == NULL || value_takes_event(assign->value);
  }
  if(expression->type == EXPRESSION_SEND && ((SendExpression*)expression)->data != NULL) {
    return value_takes_event(((SendExpression*)expression)->data);
  }
  if(expression->type == EXPRESSION_REMOVE) {
    return value_takes_event(((RemoveExpression*)expression)->value);
  }
  if(expression->type == EXPRESSION_CLEAR) {
    return false;
  }
  return true;
}

bool printer_actions_take_event(Printer* printer, TransitionAction* action) {
  for(; action != NULL; action = action->next) {
    if(printer_action_takes_event(printer, action)) {
      return true;
    }
  }
  return false;
}

AssignExpression* printer_action_spawn(Printer* printer, TransitionAction* action) {
  Expression* expression = printer_action_expression(printer, action);
  if(expression == NULL || expression->type != EXPRESSION_ASSIGN) {
    return NULL;
  }
  AssignExpression* assign = (AssignExpression*)expression;
  if(assign->value == NULL || assign->value->type != EXPRESSION_SPAWN) {
    return NULL;
  }
  return assign;
}

void printer_add_delay_length(Printer* printer, DelayExpression* delay) {
  JSBuilder* jsb = printer->jsb;
  if(delay->ref == NULL) {
    js_builder_add_format(jsb, "%d", delay->time);
  } else if(delay->ref->type == EXPRESSION_IDENTIFIER) {
    js_builder_add_format(jsb, "%s(machine.context, event%s)", printer_import_name(printer, ((IdentifierExpression*)delay->ref)->name), printer_refs_arg(printer));
  } else if(delay->ref->type == EXPRESSION_SYMBOL) {
    js_builder_add_format(jsb, "delays.%s(machine.context, event%s)", ((SymbolExpression*)delay->ref)->name, printer_refs_arg(printer));
  }
}

// What a guard tests: the function it calls, or the path it reads.
static Expression* guard_ref(Printer* printer, TransitionGuard* guard, bool warn) {
  if(guard->name != NULL) {
    AssignmentNode* binding = str_map_get(printer->bindings, guard->name);
    if(binding == NULL) {
      if(warn) {
        printer_warnf(printer, LUCY_STREAM_STDOUT, "Unknown guard [%s].\n", guard->name);
      }
      return NULL;
    }
    return binding->value;
  }
  return guard->expression != NULL ? guard->expression->ref : NULL;
}

// What a guard tests without calling a function: a path, or is(...), with
// any ! taken off. NULL for one that calls a function.
static Expression* guard_value(Printer* printer, TransitionGuard* guard) {
  Expression* ref = guard_ref(printer, guard, false);
  if(ref != NULL && ref->type == EXPRESSION_NOT) {
    ref = ((NotExpression*)ref)->ref;
  }
  return ref != NULL && (ref->type == EXPRESSION_MEMBER || ref->type == EXPRESSION_IS) ? ref : NULL;
}

bool printer_guards_take_event(Printer* printer, TransitionGuard* guard) {
  for(; guard != NULL; guard = guard->next) {
    Expression* value = guard_value(printer, guard);
    if(value == NULL || (value->type == EXPRESSION_MEMBER && value_takes_event(value))) {
      return true;
    }
  }
  return false;
}

bool printer_guards_call_out(Printer* printer, TransitionGuard* guard) {
  for(; guard != NULL; guard = guard->next) {
    if(guard_value(printer, guard) == NULL) {
      return true;
    }
  }
  return false;
}

void printer_add_guards(Printer* printer, TransitionGuard* guard) {
  JSBuilder* jsb = printer->jsb;
  for(; guard != NULL; guard = guard->next) {
    Expression* ref = guard_ref(printer, guard, true);
    bool negate = ref != NULL && ref->type == EXPRESSION_NOT;
    if(negate) {
      ref = ((NotExpression*)ref)->ref;
    }
    if(ref != NULL && ref->type == EXPRESSION_IS) {
      IsExpression* is = (IsExpression*)ref;
      // A test with || in it is in parentheses already.
      js_builder_add_str(jsb, printer_is_test(printer, printer->machine, is, printer_is_state(printer, is, "machine.context"), negate));
      if(guard->next != NULL) {
        js_builder_add_str(jsb, " && ");
      }
      continue;
    }
    if(negate) {
      js_builder_add_str(jsb, "!");
    }
    if(ref == NULL) {
      js_builder_add_str(jsb, "true");
    } else if(ref->type == EXPRESSION_IDENTIFIER) {
      js_builder_add_format(jsb, "%s(machine.context, event%s)", printer_import_name(printer, ((IdentifierExpression*)ref)->name), printer_refs_arg(printer));
    } else if(ref->type == EXPRESSION_SYMBOL) {
      js_builder_add_format(jsb, "guards.%s(machine.context, event%s)", ((SymbolExpression*)ref)->name, printer_refs_arg(printer));
    } else if(ref->type == EXPRESSION_MEMBER) {
      add_path(printer, "machine.context", (MemberExpression*)ref);
    } else {
      js_builder_add_str(jsb, "true");
    }
    if(guard->next != NULL) {
      js_builder_add_str(jsb, " && ");
    }
  }
}
