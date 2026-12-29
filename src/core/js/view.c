#include "printer.h"

#include <stdbool.h>
#include <stdio.h>
#include <string.h>

#include "../support/str_set.h"

/*
 * Views. A machine's markup is parsed once, the first time a machine of
 * its kind is made, into a <template>, whose fragment each machine clones.
 * The nodes that change or listen are found by walking from the top, with
 * firstChild and nextSibling. In the markup, <!> marks where a key's text,
 * a list of machines or a state's part goes.
 *
 * Nothing compares or re-renders. The compiler knows where each key is
 * assigned, so the text that shows it is changed right after the assign;
 * append and remove each add or take out one machine's nodes; and a
 * state's part goes in and out in its enter and exit functions.
 */

// What the helpers of a module that hydrates have to include.
typedef struct AdoptNeeds {
  // A template is parsed: a machine makes its own nodes, or a state has a
  // part, which is always made.
  bool template;
  // claimText and clearRegion are called.
  bool claim;
  bool clear;
  // The html helper is called: a machine makes its own view or a part with
  // set:html in it, or one that adopts has one whose key is assigned.
  bool html;
} AdoptNeeds;

static void find_adopt_needs(Printer* printer, AdoptNeeds* needs);

// Names a view's variables can't take: the output's own, and JavaScript's.
static const char* const taken_names[] = {
  "machine", "states", "context", "event", "listeners", "notify", "queue", "busy", "run", "parent",
  "dom", "nodes", "template", "data", "handler", "listener", "promise", "error", "child", "actions",
  "assigns", "delays", "guards", "services", "actor", "node", "part", "attr", "element", "name", "value",
  "var", "new", "delete", "in", "do", "if", "for", "class", "const", "let", "switch", "case",
  "default", "return", "this", "with", "void", "typeof", "function", NULL
};

// A name for a variable of the view, from base: base, or base2, base3, ...
static const char* view_name(Printer* printer, JSView* view, const char* base) {
  const char* name = base;
  for(unsigned n = 2; str_set_contains(&view->names, name) || printer_is_imported(printer, name); n++) {
    char suffix[16];
    snprintf(suffix, sizeof(suffix), "%u", n);
    name = printer_concat(printer, base, suffix);
  }
  str_set_add(&view->names, name);
  return name;
}

// A tag as a variable's name: my-list as myList.
static const char* tag_name(Printer* printer, const char* tag) {
  StrBuilder* sb = str_builder_create();
  bool upper = false;
  for(const char* c = tag; *c != '\0'; c++) {
    if(*c == '-' || *c == ':' || *c == '.') {
      upper = true;
      continue;
    }
    char ch = *c;
    if(upper && ch >= 'a' && ch <= 'z') {
      ch = (char)(ch - 'a' + 'A');
    } else if(!upper && ch >= 'A' && ch <= 'Z') {
      ch = (char)(ch - 'A' + 'a');
    }
    upper = false;
    str_builder_add_char(sb, ch);
  }
  const char* name = arena_strdup(printer->arena, str_builder_peek(sb));
  str_builder_destroy(sb);
  return name;
}

// The attributes a bound key sets as a property, as the element's state
// can move away from its attribute once someone types or clicks.
static bool is_property(const char* name) {
  return strcmp(name, "value") == 0 || strcmp(name, "checked") == 0 || strcmp(name, "selected") == 0 ||
         strcmp(name, "indeterminate") == 0;
}

// The value bound to a key on a <textarea> or a <select>, or NULL. HTML
// has no attribute for either's value: a textarea's is its text, and a
// select's is which of its options is selected. So the server renders it
// that way, and the DOM sets the property, a select's once its options are
// there.
static const ViewAttribute* content_value(const ViewNode* node) {
  if(node->type != VIEW_ELEMENT || (strcmp(node->name, "textarea") != 0 && strcmp(node->name, "select") != 0)) {
    return NULL;
  }
  for(const ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
    if(attribute->key != NULL && strcmp(attribute->name, "value") == 0) {
      return attribute;
    }
  }
  return NULL;
}

// Whether a value of the view shows a list of machines: a key that
// append adds to, as it is.
static bool shows_list(StrSet* lists, const ViewNode* node) {
  return node->is == NULL && node->path == NULL && !node->negate && str_set_contains(lists, node->name);
}

// Whether a value of the view shows the machine kept in a key: a key that
// assign spawns into, as it is. One that append adds to as well is a
// list (the compiler warns about it).
static bool shows_kept(StrSet* lists, StrSet* kept, const ViewNode* node) {
  return node->is == NULL && node->path == NULL && !node->negate && str_set_contains(kept, node->name) &&
         !str_set_contains(lists, node->name);
}

// Whether a value of the view shows machines' views: a list's, or the one
// a key keeps.
static bool shows_machines(StrSet* lists, StrSet* kept, const ViewNode* node) {
  return shows_list(lists, node) || shows_kept(lists, kept, node);
}

static void collect_lists(Printer* printer, JSState* state, StrSet* lists, StrSet* kept);

// What a binding reads, as JavaScript: context.key, context.user?.name,
// !context.done. Each name after the key may not be there, so it is
// read with ?.
static const char* binding_value(Printer* printer, const char* context, const char* key, const PathStep* path, bool negate) {
  StrBuilder* sb = str_builder_create();
  str_builder_add_format(sb, "%s%s.%s", negate ? "!" : "", context, key);
  for(; path != NULL; path = path->next) {
    str_builder_add_format(sb, "?.%s", path->name);
  }
  const char* value = arena_strdup(printer->arena, str_builder_peek(sb));
  str_builder_destroy(sb);
  return value;
}

// The same as text: nothing for null and undefined. A negated value is
// always a boolean.
static const char* binding_text(Printer* printer, const char* context, const char* key, const PathStep* path, bool negate) {
  const char* value = binding_value(printer, context, key, path, negate);
  return negate ? value : printer_concat(printer, value, " ?? ''");
}

// Whether an attribute shows keys: bound to one, name={key}, or mixed,
// name="text {key}", or a state, name={is(state)}.
static bool is_bound(const ViewAttribute* attribute) {
  return attribute->key != NULL || attribute->parts != NULL || attribute->is != NULL;
}

// Text in a JavaScript template literal.
static void add_template_text(StrBuilder* sb, const char* text) {
  for(const char* c = text; *c != '\0'; c++) {
    if(*c == '\n') {
      str_builder_add_str(sb, "\\n");
      continue;
    }
    if(*c == '\r') {
      str_builder_add_str(sb, "\\r");
      continue;
    }
    if(*c == '\\' || *c == '`' || (*c == '$' && c[1] == '{')) {
      str_builder_add_char(sb, '\\');
    }
    str_builder_add_char(sb, *c);
  }
}

// A mixed attribute's value, as JavaScript: a template literal of its text,
// with each key or path shown as text is, nothing for null and undefined.
static const char* mixed_value(Printer* printer, const char* context, const ViewAttribute* attribute) {
  StrBuilder* sb = str_builder_create();
  str_builder_add_char(sb, '`');
  for(const AttributePart* part = attribute->parts; part != NULL; part = part->next) {
    if(part->text != NULL) {
      add_template_text(sb, part->text);
    } else {
      str_builder_add_format(sb, "${%s}", binding_text(printer, context, part->key, part->path, false));
    }
  }
  str_builder_add_char(sb, '`');
  const char* value = arena_strdup(printer->arena, str_builder_peek(sb));
  str_builder_destroy(sb);
  return value;
}

// Set a mixed attribute of element from the context, as a whole: value as
// the property, as a bound one is, and any other with setAttribute, as it
// is always there.
static void print_mixed_set(Printer* printer, const char* element, const ViewAttribute* attribute, const char* context) {
  const char* value = mixed_value(printer, context, attribute);
  if(strcmp(attribute->name, "value") == 0) {
    js_builder_line(printer->jsb, "%s.value = %s;", element, value);
  } else {
    js_builder_line(printer->jsb, "%s.setAttribute('%s', %s);", element, attribute->name, value);
  }
}

// Note whether any attribute bound to a key is set with the attr helper,
// and whether any element's content is set with the html one.
static void find_bound_attributes(Printer* printer, ViewNode* node) {
  for(; node != NULL; node = node->next) {
    for(ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
      if(attribute->html) {
        printer->needs_html = true;
        continue;
      }
      // On a server every bound attribute is written with the helper, but
      // a textarea's value, which is its text. A select's marks its options.
      if((attribute->key != NULL || attribute->is != NULL) && (printer->ssr || !is_property(attribute->name)) &&
         !(printer->ssr && attribute == content_value(node) && strcmp(node->name, "textarea") == 0)) {
        printer->needs_attr = true;
        if(strncmp(attribute->name, "aria-", 5) == 0 || strncmp(attribute->name, "data-", 5) == 0) {
          printer->needs_attr_words = true;
        }
      }
    }
    find_bound_attributes(printer, node->child);
  }
}

static void find_slots(Printer* printer, JSView* view, ViewNode* node) {
  for(; node != NULL; node = node->next) {
    if(node->type == VIEW_PART) {
      if(str_map_get(view->slots, node->name) != NULL) {
        printer_warn_at(printer, node->start, "The view has {part(%s)} more than once; only the first is used.\n", node->name);
      } else {
        // Its variable is named when the view is printed.
        str_map_set(view->slots, node->name, node);
      }
    }
    find_slots(printer, view, node->child);
  }
}

// The elements of nodes named with ref:, added to the view's refs. A name
// is used once in a machine's view and its parts. svg says the nodes are
// inside an <svg>.
static void collect_refs(Printer* printer, JSView* view, StrMap* seen, ViewNode* node, JSState* state, bool svg) {
  for(; node != NULL; node = node->next) {
    if(node->type != VIEW_ELEMENT) {
      continue;
    }
    bool in_svg = svg || strcmp(node->name, "svg") == 0;
    for(ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
      if(attribute->ref == NULL) {
        continue;
      }
      if(str_map_get(seen, attribute->ref) != NULL) {
        StrBuilder* sb = str_builder_create();
        str_builder_add_format(sb,
          "The view names an element ref:%s already. A ref's name is used once in a machine's view and its parts: give this one another.",
          attribute->ref);
        printer_error_at(printer, attribute->start, str_builder_peek(sb));
        str_builder_destroy(sb);
        continue;
      }
      JSViewRef* ref = ARENA_NEW(printer->arena, JSViewRef);
      ref->name = attribute->ref;
      ref->element = node;
      ref->state = state;
      ref->svg = in_svg;
      str_map_set(seen, attribute->ref, ref);
      JSViewRef** tail = &view->refs;
      while(*tail != NULL) {
        tail = &(*tail)->next;
      }
      *tail = ref;
    }
    // A foreignObject's children are HTML again.
    collect_refs(printer, view, seen, node->child, state, in_svg && strcmp(node->name, "foreignObject") != 0);
  }
}

static void collect_part_refs(Printer* printer, JSView* view, StrMap* seen, JSState* state) {
  for(; state != NULL; state = state->next) {
    if(state->node->part != NULL) {
      collect_refs(printer, view, seen, state->node->part, state, false);
    }
    collect_part_refs(printer, view, seen, state->child);
  }
}

static void prepare_parts(Printer* printer, JSMachine* machine, JSState* state) {
  for(; state != NULL; state = state->next) {
    StateNode* node = state->node;
    if(node->part_name != NULL) {
      if(machine->view == NULL || str_map_get(machine->view->slots, node->part_name) == NULL) {
        printer_warn_state(printer, state,
          "State [%s] has a part, view(%s), but the machine's view has no {part(%s)} to put it in.\n",
          state->path, node->part_name, node->part_name);
      } else if(printer->ssr) {
        // render() writes the part when the machine is in the state.
        find_bound_attributes(printer, node->part);
      } else {
        const char* name = printer_capitalize(printer, node->part_name);
        state->part_var = view_name(printer, machine->view, printer_concat(printer, state->var, name));
        state->part_make = view_name(printer, machine->view, printer_concat(printer, printer_concat(printer, "make", state->ident), name));
        find_bound_attributes(printer, node->part);
        state->part_template = printer_free_name(printer,
          printer_concat(printer, printer_concat(printer, printer_concat(printer, machine->name, state->ident), name), "View"));
      }
    }
    prepare_parts(printer, machine, state->child);
  }
}

// The first node of the view, or of a part, that shows the machines of
// each key: a list's, or the one a key keeps.
static void find_shown(ViewNode* node, StrSet* lists, StrSet* kept, StrMap* shown) {
  for(; node != NULL; node = node->next) {
    if(node->type == VIEW_VALUE && shows_machines(lists, kept, node) && str_map_get(shown, node->name) == NULL) {
      str_map_set(shown, node->name, node);
    }
    find_shown(node->child, lists, kept, shown);
  }
}

static void find_parts_shown(JSState* state, StrSet* lists, StrSet* kept, StrMap* shown) {
  for(; state != NULL; state = state->next) {
    find_shown(state->node->part, lists, kept, shown);
    find_parts_shown(state->child, lists, kept, shown);
  }
}

typedef struct ShownCheck {
  StrSet* lists;
  StrMap* shown;
  // The keys an error was reported for, so it is once each.
  StrSet reported;
} ShownCheck;

// A machine of this file spawned into a key the view shows has to have a
// view of its own to show. One from elsewhere can't be checked.
static void check_spawn_views(Printer* printer, TransitionAction* action, void* data) {
  ShownCheck* check = data;
  for(; action != NULL; action = action->next) {
    AssignExpression* assign = printer_action_spawn(printer, action);
    if(assign == NULL) {
      continue;
    }
    ViewNode* node = str_map_get(check->shown, assign->key);
    Expression* target = ((SpawnExpression*)assign->value)->target;
    if(node == NULL || target->type != EXPRESSION_IDENTIFIER) {
      continue;
    }
    const char* name = ((IdentifierExpression*)target)->name;
    JSMachine* child = printer_find_machine(printer, name);
    if(child == NULL || child->node->has_view || !str_set_add(&check->reported, assign->key)) {
      continue;
    }
    StrBuilder* sb = str_builder_create();
    if(str_set_contains(check->lists, assign->key)) {
      str_builder_add_format(sb,
        "The view shows the list [%s], but machine [%s], which is appended to it, has no view to show. Give %s a view { }, or show something of the list through a path, as {%s.length}.",
        assign->key, name, name, assign->key);
    } else {
      str_builder_add_format(sb,
        "The view shows the machine kept in [%s], but machine [%s], which is spawned into it, has no view to show. Give %s a view { }, or show something of it through a path, as {%s.state}.",
        assign->key, name, name, assign->key);
    }
    printer_error_at(printer, node->start, str_builder_peek(sb));
    str_builder_destroy(sb);
  }
}

static void visit_actions(Printer* printer, JSState* state, void (*visit)(Printer*, TransitionAction*, void*), void* data);

static void check_shown_machines(Printer* printer, JSMachine* machine) {
  StrSet lists;
  StrSet kept;
  str_set_init(&lists, printer->arena);
  str_set_init(&kept, printer->arena);
  collect_lists(printer, machine->states, &lists, &kept);
  ShownCheck check = { .lists = &lists, .shown = str_map_create(printer->arena) };
  str_set_init(&check.reported, printer->arena);
  find_shown(machine->node->view, &lists, &kept, check.shown);
  find_parts_shown(machine->states, &lists, &kept, check.shown);
  visit_actions(printer, machine->states, check_spawn_views, &check);
}

void printer_prepare_views(Printer* printer) {
  printer_mark_spawned(printer);
  for(JSMachine* machine = printer->machines; machine != NULL; machine = machine->next) {
    MachineNode* node = machine->node;
    machine->adopts = printer->hydrate && !printer->ssr && node->has_view && !machine->spawned;
    if(node->has_view) {
      JSView* view = ARENA_NEW(printer->arena, JSView);
      view->lists = str_map_create(printer->arena);
      view->kept = str_map_create(printer->arena);
      view->slots = str_map_create(printer->arena);
      str_set_init(&view->names, printer->arena);
      for(size_t i = 0; taken_names[i] != NULL; i++) {
        str_set_add(&view->names, taken_names[i]);
      }
      const char* const helpers[] = { printer->hydrate_option, printer->claim_text, printer->clear_region,
        printer->escape, printer->render, printer->template, printer->attr, printer->html, printer->refs };
      for(size_t i = 0; i < sizeof(helpers) / sizeof(helpers[0]); i++) {
        str_set_add(&view->names, helpers[i]);
      }
      view->template_var = printer_free_name(printer, printer_concat(printer, machine->name, "View"));
      find_slots(printer, view, node->view);
      find_bound_attributes(printer, node->view);
      for(ViewNode* top = node->view; top != NULL; top = top->next) {
        if(top->type == VIEW_ELEMENT && (strcmp(top->name, "option") == 0 || strcmp(top->name, "optgroup") == 0)) {
          view->option_param = true;
          // It marks its option with the helper.
          printer->needs_attr = printer->needs_attr || printer->ssr;
        }
      }
      machine->view = view;
      StrMap* seen = str_map_create(printer->arena);
      collect_refs(printer, view, seen, node->view, NULL, false);
      collect_part_refs(printer, view, seen, machine->states);
      check_shown_machines(printer, machine);
    }
    prepare_parts(printer, machine, machine->states);
  }
}

static bool any_view(Printer* printer) {
  for(JSMachine* machine = printer->machines; machine != NULL; machine = machine->next) {
    if(machine->view != NULL) {
      return true;
    }
  }
  return false;
}

// The ssr target's helpers: escaping, and the attribute bound to a key.
static void print_ssr_helpers(Printer* printer) {
  JSBuilder* jsb = printer->jsb;
  js_builder_line(jsb, "// A value as HTML text, or an attribute's value.");
  js_builder_open(jsb, "function %s(value%s) {", printer->escape, printer->ts ? ": unknown" : "");
  js_builder_line(jsb, "return String(value ?? '').replace(/[&<>\"]/g, c => '&#' + c.charCodeAt(0) + ';');");
  js_builder_close(jsb, "}");
  js_builder_blank(jsb);
  if(printer->needs_html) {
    js_builder_line(jsb, "// The HTML a key shows with set:html: a string as it is, and nothing for");
    js_builder_line(jsb, "// null and undefined. A server has no DOM, so anything else is an error.");
    js_builder_open(jsb, "function %s(value%s, name%s) {", printer->html,
      printer->ts ? ": unknown" : "", printer->ts ? ": string" : "");
    js_builder_open(jsb, "if(value == null) {");
    js_builder_line(jsb, "return '';");
    js_builder_close(jsb, "}");
    js_builder_open(jsb, "if(typeof value !== 'string') {");
    js_builder_line(jsb, "const kind = typeof value === 'object' ? 'an object' : 'a ' + typeof value;");
    js_builder_line(jsb, "throw new TypeError('render(): set:html={' + name + '} has to be a string of HTML on the server, not ' + kind + '.');");
    js_builder_close(jsb, "}");
    js_builder_line(jsb, "return value;");
    js_builder_close(jsb, "}");
    js_builder_blank(jsb);
  }
  if(printer->needs_attr) {
    js_builder_line(jsb, "// An attribute bound to a key: there for true and other values, as");
    if(printer->needs_attr_words) {
      js_builder_line(jsb, "// written, and left out for false, null and undefined. aria- and data-");
      js_builder_line(jsb, "// attributes are strings, so true and false are written as words.");
    } else {
      js_builder_line(jsb, "// written, and left out for false, null and undefined.");
    }
    js_builder_open(jsb, "function %s(name%s, value%s) {", printer->attr,
      printer->ts ? ": string" : "", printer->ts ? ": unknown" : "");
    if(printer->needs_attr_words) {
      js_builder_open(jsb, "if(typeof value === 'boolean' && /^(aria|data)-/.test(name)) {");
      js_builder_line(jsb, "value = String(value);");
      js_builder_close(jsb, "}");
    }
    js_builder_open(jsb, "if(value == null || value === false) {");
    js_builder_line(jsb, "return '';");
    js_builder_close(jsb, "}");
    js_builder_line(jsb, "return value === true ? ' ' + name : ' ' + name + '=\"' + %s(value) + '\"';", printer->escape);
    js_builder_close(jsb, "}");
    js_builder_blank(jsb);
  }
}

void printer_print_view_helper(Printer* printer) {
  if(!any_view(printer)) {
    return;
  }
  if(printer->ssr) {
    print_ssr_helpers(printer);
    return;
  }
  JSBuilder* jsb = printer->jsb;
  AdoptNeeds needs = { 0 };
  find_adopt_needs(printer, &needs);
  if(needs.template) {
    js_builder_line(jsb, "// Markup, parsed once into a fragment for the machines to clone.");
    js_builder_open(jsb, "function %s(html%s) {", printer->template, printer->ts ? ": string" : "");
    js_builder_line(jsb, "const element = document.createElement('template');");
    js_builder_line(jsb, "element.innerHTML = html;");
    js_builder_line(jsb, "return element.content;");
    js_builder_close(jsb, "}");
    js_builder_blank(jsb);
  }
  if(needs.claim) {
    js_builder_line(jsb, "// The text node the server rendered for a key, after its <!--[--> marker,");
    js_builder_line(jsb, "// or an empty one put there if its text was empty.");
    js_builder_open(jsb, "function %s(start%s) {", printer->claim_text, printer->ts ? ": any" : "");
    js_builder_line(jsb, "let text = start.nextSibling;");
    js_builder_open(jsb, "if(text.nodeType !== 3) {");
    js_builder_line(jsb, "text = document.createTextNode('');");
    js_builder_line(jsb, "start.after(text);");
    js_builder_close(jsb, "}");
    js_builder_line(jsb, "return text;");
    js_builder_close(jsb, "}");
    js_builder_blank(jsb);
  }
  if(needs.clear) {
    js_builder_line(jsb, "// Remove what the server rendered between a <!--[--> marker and its <!--]-->,");
    js_builder_line(jsb, "// a list's machines or a state's part, and return the <!--]-->.");
    js_builder_open(jsb, "function %s(start%s) {", printer->clear_region, printer->ts ? ": any" : "");
    js_builder_line(jsb, "let depth = 0;");
    js_builder_open(jsb, "for(let node = start.nextSibling; ; node = start.nextSibling) {");
    js_builder_open(jsb, "if(node.nodeType === 8) {");
    js_builder_open(jsb, "if(node.data === '[') {");
    js_builder_line(jsb, "depth++;");
    js_builder_close(jsb, "} else if(node.data === ']' && depth-- === 0) {");
    jsb->depth++;
    js_builder_line(jsb, "return node;");
    js_builder_close(jsb, "}");
    js_builder_close(jsb, "}");
    js_builder_line(jsb, "node.remove();");
    js_builder_close(jsb, "}");
    js_builder_close(jsb, "}");
    js_builder_blank(jsb);
  }
  if(printer->needs_attr) {
    js_builder_line(jsb, "// An attribute bound to a key: there for true and other values, as");
    if(printer->needs_attr_words) {
      js_builder_line(jsb, "// written, and gone for false, null and undefined. aria- and data-");
      js_builder_line(jsb, "// attributes are strings, so true and false are written as words.");
    } else {
      js_builder_line(jsb, "// written, and gone for false, null and undefined.");
    }
    js_builder_open(jsb, "function %s(element%s, name%s, value%s) {", printer->attr,
      printer->ts ? ": Element" : "", printer->ts ? ": string" : "", printer->ts ? ": unknown" : "");
    if(printer->needs_attr_words) {
      js_builder_open(jsb, "if(typeof value === 'boolean' && /^(aria|data)-/.test(name)) {");
      js_builder_line(jsb, "value = String(value);");
      js_builder_close(jsb, "}");
    }
    js_builder_open(jsb, "if(value == null || value === false) {");
    js_builder_line(jsb, "element.removeAttribute(name);");
    js_builder_close(jsb, "} else {");
    jsb->depth++;
    js_builder_line(jsb, "element.setAttribute(name, value === true ? '' : String(value));");
    js_builder_close(jsb, "}");
    js_builder_close(jsb, "}");
    js_builder_blank(jsb);
  }
  if(needs.html) {
    js_builder_line(jsb, "// An element's content, from a key it shows with set:html: a string as");
    js_builder_line(jsb, "// HTML, a node as it is, and nothing for null and undefined.");
    js_builder_open(jsb, "function %s(element%s, value%s) {", printer->html,
      printer->ts ? ": Element" : "", printer->ts ? ": any" : "");
    js_builder_open(jsb, "if(value == null) {");
    js_builder_line(jsb, "element.replaceChildren();");
    js_builder_close(jsb, "} else if(typeof value.nodeType === 'number') {");
    jsb->depth++;
    js_builder_line(jsb, "element.replaceChildren(value);");
    js_builder_close(jsb, "} else {");
    jsb->depth++;
    js_builder_line(jsb, "element.innerHTML = value;");
    js_builder_close(jsb, "}");
    js_builder_close(jsb, "}");
    js_builder_blank(jsb);
  }
}

static void part_templates(Printer* printer, JSState* state) {
  for(; state != NULL; state = state->next) {
    if(state->part_var != NULL) {
      js_builder_line(printer->jsb, "let %s;", state->part_template);
    }
    part_templates(printer, state->child);
  }
}

void printer_print_view_templates(Printer* printer, JSMachine* machine) {
  if(machine->view == NULL || printer->ssr) {
    return;
  }
  if(!machine->adopts) {
    js_builder_line(printer->jsb, "let %s;", machine->view->template_var);
  }
  part_templates(printer, machine->states);
  js_builder_blank(printer->jsb);
}

// Whether an element has no children or end tag.
static bool is_void(const char* tag) {
  static const char* const void_elements[] = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr", NULL
  };
  for(size_t i = 0; void_elements[i] != NULL; i++) {
    if(strcmp(void_elements[i], tag) == 0) {
      return true;
    }
  }
  return false;
}

// The markup of nodes, for the template: as written, but with no event
// attributes, and <!> where a key, a list or a part goes.
static void add_markup(StrBuilder* sb, ViewNode* node) {
  for(; node != NULL; node = node->next) {
    switch(node->type) {
      case VIEW_ELEMENT: {
        str_builder_add_format(sb, "<%s", node->name);
        for(ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
          if(attribute->event != NULL || attribute->ref != NULL || is_bound(attribute)) {
            continue;
          }
          str_builder_add_format(sb, " %s", attribute->name);
          if(attribute->value != NULL) {
            str_builder_add_format(sb, "=%s", attribute->value);
          }
        }
        str_builder_add_str(sb, ">");
        if(!is_void(node->name)) {
          add_markup(sb, node->child);
          str_builder_add_format(sb, "</%s>", node->name);
        }
        break;
      }
      case VIEW_TEXT: {
        str_builder_add_str(sb, node->text);
        break;
      }
      case VIEW_VALUE:
      case VIEW_PART: {
        str_builder_add_str(sb, "<!>");
        break;
      }
    }
  }
}

// The template's markup as a JavaScript string, in single quotes. With
// anchor, a <!> before it marks where the view starts.
static const char* anchored_markup_string(Printer* printer, ViewNode* nodes, bool anchor) {
  StrBuilder* markup = str_builder_create();
  if(anchor) {
    str_builder_add_str(markup, "<!>");
  }
  add_markup(markup, nodes);
  StrBuilder* sb = str_builder_create();
  str_builder_add_char(sb, '\'');
  for(const char* c = str_builder_peek(markup); *c != '\0'; c++) {
    if(*c == '\\' || *c == '\'') {
      str_builder_add_char(sb, '\\');
    }
    str_builder_add_char(sb, *c);
  }
  str_builder_add_char(sb, '\'');
  const char* result = arena_strdup(printer->arena, str_builder_peek(sb));
  str_builder_destroy(markup);
  str_builder_destroy(sb);
  return result;
}

static const char* markup_string(Printer* printer, ViewNode* nodes) {
  return anchored_markup_string(printer, nodes, false);
}

// What a walk of a view is for: the factory's own view, or a state's part,
// made later, when the context is the machine's.
typedef struct Walk {
  Printer* printer;
  JSMachine* machine;
  JSView* view;
  bool in_part;
  // The keys the machine assigns, whose text changes.
  StrSet* assigned;
  // The keys it appends to, which are lists of machines, and the ones it
  // spawns one machine into, which it keeps.
  StrSet* lists;
  StrSet* kept;
  // The <select value={key}> the walk is inside, if any.
  ViewNode* select;
} Walk;

// Whether the element listens, has an attribute bound to a key, or is
// named with ref:.
static bool has_event(ViewNode* node) {
  for(ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
    if(attribute->event != NULL || attribute->ref != NULL || is_bound(attribute)) {
      return true;
    }
  }
  return false;
}

// Whether the output has to find node: it changes or listens, or is on the
// way to something that does.
static bool needs_var(ViewNode* node) {
  if(node->type == VIEW_VALUE || node->type == VIEW_PART) {
    return true;
  }
  if(node->type != VIEW_ELEMENT) {
    return false;
  }
  if(has_event(node)) {
    return true;
  }
  for(ViewNode* child = node->child; child != NULL; child = child->next) {
    if(needs_var(child)) {
      return true;
    }
  }
  return false;
}

static const char* node_var_base(Walk* walk, ViewNode* node) {
  Printer* printer = walk->printer;
  switch(node->type) {
    case VIEW_ELEMENT:
      return tag_name(printer, node->name);
    case VIEW_VALUE:
      if(node->is != NULL) {
        return "isMarker";
      }
      return printer_concat(printer, node->name, shows_machines(walk->lists, walk->kept, node) ? "End" : "Marker");
    case VIEW_PART:
      return printer_concat(printer, node->name, "Slot");
    case VIEW_TEXT:
      break;
  }
  return "text";
}

// The consts that find the nodes the output needs, under parent: each the
// node before it, or its parent, and a step.
static void print_walk_from(Walk* walk, const char* first, ViewNode* children);

static void print_walk(Walk* walk, const char* parent, ViewNode* children) {
  print_walk_from(walk, printer_concat(walk->printer, parent, ".firstChild"), children);
}

// The same, with first the expression for the first of children.
static void print_walk_from(Walk* walk, const char* first, ViewNode* children) {
  JSBuilder* jsb = walk->printer->jsb;
  ViewNode* last = NULL;
  for(ViewNode* child = children; child != NULL; child = child->next) {
    if(needs_var(child)) {
      last = child;
    }
  }
  if(last == NULL) {
    return;
  }
  const char* path = first;
  for(ViewNode* child = children; child != NULL; child = child->next) {
    if(needs_var(child)) {
      if(child->var != NULL) {
        // Declared already, for an assign to reach it.
        js_builder_line(jsb, "%s = %s;", child->var, path);
      } else {
        child->var = view_name(walk->printer, walk->view, node_var_base(walk, child));
        js_builder_line(jsb, "const %s = %s;", child->var, path);
      }
      path = child->var;
    }
    if(child == last) {
      break;
    }
    path = printer_concat(walk->printer, path, ".nextSibling");
  }
  for(ViewNode* child = children; child != NULL; child = child->next) {
    if(child->type == VIEW_ELEMENT && child->var != NULL) {
      print_walk(walk, child->var, child->child);
    }
    if(child == last) {
      break;
    }
  }
}

// Note that var, a text node or, with attribute, an element, shows key,
// so that an assign of the key changes it.
static JSViewText* add_binding(Walk* walk, const char* key, PathStep* path, bool negate, const char* var, const char* attribute) {
  JSViewText* entry = ARENA_NEW(walk->printer->arena, JSViewText);
  entry->key = key;
  entry->path = path;
  entry->negate = negate;
  entry->var = var;
  entry->attribute = attribute;
  entry->in_part = walk->in_part;
  // In the order they are in the view, which is the order they change in.
  JSViewText** tail = &walk->view->texts;
  while(*tail != NULL) {
    tail = &(*tail)->next;
  }
  *tail = entry;
  return entry;
}

// Note that a mixed attribute of the element var shows each key in it
// that the machine assigns, once each.
static void add_mixed_bindings(Walk* walk, const char* var, const ViewAttribute* attribute) {
  for(const AttributePart* part = attribute->parts; part != NULL; part = part->next) {
    if(part->key == NULL || !str_set_contains(walk->assigned, part->key)) {
      continue;
    }
    bool earlier = false;
    for(const AttributePart* other = attribute->parts; other != part; other = other->next) {
      earlier = earlier || (other->key != NULL && strcmp(other->key, part->key) == 0);
    }
    if(!earlier) {
      add_binding(walk, part->key, NULL, false, var, attribute->name)->mixed = attribute;
    }
  }
}

// Name the text node that shows a value, which an assign of its key
// changes.
static const char* add_text(Walk* walk, ViewNode* node) {
  const char* text = view_name(walk->printer, walk->view, printer_concat(walk->printer, node->name, "Text"));
  add_binding(walk, node->name, node->path, node->negate, text, NULL);
  return text;
}

// Note that var, a text node or, with attribute, an element, shows is,
// so that a change of the state sets it again.
static void add_is_binding(Walk* walk, const IsExpression* is, bool negate, const char* var, const char* attribute) {
  JSViewIs* entry = ARENA_NEW(walk->printer->arena, JSViewIs);
  entry->is = is;
  entry->negate = negate;
  entry->var = var;
  entry->attribute = attribute;
  entry->in_part = walk->in_part;
  JSViewIs** tail = &walk->view->is_bindings;
  while(*tail != NULL) {
    tail = &(*tail)->next;
  }
  *tail = entry;
}

// What is shows as the view is made, as JavaScript: in the factory, the
// machine's own state is the one it starts in, so true or false; in a
// part, made later, its state now; and a kept machine's state now.
static const char* is_initial(Walk* walk, const IsExpression* is, bool negate) {
  Printer* printer = walk->printer;
  if(is->key == NULL && !walk->in_part) {
    return printer_is_initially(walk->machine, is) != negate ? "true" : "false";
  }
  return printer_is_test(printer, walk->machine, is, printer_is_state(printer, is, walk->in_part ? "machine.context" : "context"), negate);
}

// Whether an element of a part has an attribute bound to a key the
// machine assigns, or to is(...), so that its variable has to be the
// factory's.
static bool has_assigned_attribute(Walk* walk, ViewNode* node) {
  for(ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
    if((attribute->key != NULL && str_set_contains(walk->assigned, attribute->key)) || attribute->is != NULL) {
      return true;
    }
    for(const AttributePart* part = attribute->parts; part != NULL; part = part->next) {
      if(part->key != NULL && str_set_contains(walk->assigned, part->key)) {
        return true;
      }
    }
  }
  return false;
}

// Note where a list of machines is shown, which its changes reach. A
// machine's nodes can be in one place only, so a list is shown once.
static bool show_list_once(Walk* walk, ViewNode* node) {
  if(str_map_get(walk->view->lists, node->name) != NULL) {
    printer_warn_at(walk->printer, node->start,
      "The view shows the list [%s] more than once, but a machine's nodes can be in one place only: it is shown only in the first.\n",
      node->name);
    return false;
  }
  str_map_set(walk->view->lists, node->name, node);
  node->select = walk->select;
  return true;
}

// The same for the machine kept in a key, which an assign of the key
// reaches.
static bool show_kept_once(Walk* walk, ViewNode* node) {
  if(str_map_get(walk->view->kept, node->name) != NULL) {
    printer_warn_at(walk->printer, node->start,
      "The view shows the machine kept in [%s] more than once, but a machine's nodes can be in one place only: it is shown only in the first.\n",
      node->name);
    return false;
  }
  str_map_set(walk->view->kept, node->name, node);
  node->select = walk->select;
  node->in_part = walk->in_part;
  return true;
}

// Whether an element is named with ref:.
static bool has_ref(const ViewNode* node) {
  for(const ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
    if(attribute->ref != NULL) {
      return true;
    }
  }
  return false;
}

// A part's text nodes that show assigned keys are the factory's variables,
// so an assign can reach them, declared before the part is made. Each one's
// name is kept in its node's text. So are the markers of its lists and of
// the machines it keeps (with the machine shown, in the node's text), the
// elements an assign changes (a select whose options are a list, for one),
// and the ones named with ref:, which entering the state puts in the refs.
static void declare_part_texts(Walk* walk, ViewNode* node) {
  for(; node != NULL; node = node->next) {
    if(node->type == VIEW_VALUE && node->is != NULL) {
      node->text = view_name(walk->printer, walk->view, "isText");
      add_is_binding(walk, node->is, node->negate, node->text, NULL);
      js_builder_line(walk->printer->jsb, "let %s;", node->text);
    } else if(node->type == VIEW_VALUE && shows_list(walk->lists, node)) {
      if(str_map_get(walk->view->lists, node->name) == NULL) {
        node->var = view_name(walk->printer, walk->view, printer_concat(walk->printer, node->name, "End"));
        js_builder_line(walk->printer->jsb, "let %s;", node->var);
      }
    } else if(node->type == VIEW_VALUE && shows_kept(walk->lists, walk->kept, node)) {
      if(str_map_get(walk->view->kept, node->name) == NULL) {
        node->var = view_name(walk->printer, walk->view, printer_concat(walk->printer, node->name, "End"));
        node->text = view_name(walk->printer, walk->view, printer_concat(walk->printer, node->name, "Shown"));
        js_builder_line(walk->printer->jsb, "let %s;", node->var);
        js_builder_line(walk->printer->jsb, "let %s;", node->text);
      }
    } else if(node->type == VIEW_VALUE && str_set_contains(walk->assigned, node->name)) {
      node->text = add_text(walk, node);
      js_builder_line(walk->printer->jsb, "let %s;", node->text);
    } else if(node->type == VIEW_ELEMENT && (has_assigned_attribute(walk, node) || content_value(node) != NULL || has_ref(node))) {
      node->var = view_name(walk->printer, walk->view, tag_name(walk->printer, node->name));
      js_builder_line(walk->printer->jsb, "let %s;", node->var);
    }
    declare_part_texts(walk, node->child);
  }
}

// The context a key's first value comes from: the factory's option, or,
// in a part made later, the machine's.
static const char* context_of(Walk* walk) {
  return walk->in_part ? "machine.context" : "context";
}

// Set the attribute of element bound to a key to value, a JavaScript
// expression, on the current line. A negated value is already a boolean.
static void print_set(Printer* printer, const char* element, const char* attribute, const char* value, bool negated) {
  JSBuilder* jsb = printer->jsb;
  if(strcmp(attribute, "value") == 0) {
    js_builder_line(jsb, negated ? "%s.value = %s;" : "%s.value = %s ?? '';", element, value);
  } else if(is_property(attribute)) {
    js_builder_line(jsb, negated ? "%s.%s = %s;" : "%s.%s = !!%s;", element, attribute, value);
  } else {
    js_builder_line(jsb, "%s(%s, '%s', %s);", printer->attr, element, attribute, value);
  }
}

// What follows the walk: each key's text put where its marker is, the
// listeners, lists filled and parts' places noted.
static void print_wiring(Walk* walk, ViewNode* node) {
  Printer* printer = walk->printer;
  JSBuilder* jsb = printer->jsb;
  for(; node != NULL; node = node->next) {
    switch(node->type) {
      case VIEW_ELEMENT: {
        const ViewAttribute* selected = content_value(node);
        for(ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
          if(attribute->event != NULL) {
            js_builder_line(jsb, "%s.addEventListener('%s', data => machine.send({ type: '%s', data }));",
              node->var, attribute->dom_event, attribute->event);
          } else if(attribute->parts != NULL) {
            add_mixed_bindings(walk, node->var, attribute);
            print_mixed_set(printer, node->var, attribute, context_of(walk));
          } else if(attribute->html) {
            if(str_set_contains(walk->assigned, attribute->key)) {
              add_binding(walk, attribute->key, attribute->path, false, node->var, NULL)->html = true;
            }
            js_builder_line(jsb, "%s(%s, %s);", printer->html, node->var,
              binding_value(printer, context_of(walk), attribute->key, attribute->path, false));
          } else if(attribute->is != NULL) {
            add_is_binding(walk, attribute->is, attribute->negate, node->var, attribute->name);
            print_set(printer, node->var, attribute->name, is_initial(walk, attribute->is, attribute->negate), true);
          } else if(attribute->key != NULL) {
            if(str_set_contains(walk->assigned, attribute->key)) {
              add_binding(walk, attribute->key, attribute->path, attribute->negate, node->var, attribute->name);
            }
            if(attribute == selected && strcmp(node->name, "select") == 0) {
              // Set once its options are in it.
              continue;
            }
            print_set(printer, node->var, attribute->name,
              binding_value(printer, context_of(walk), attribute->key, attribute->path, attribute->negate), attribute->negate);
          }
        }
        ViewNode* outer = walk->select;
        if(selected != NULL && strcmp(node->name, "select") == 0) {
          walk->select = node;
        }
        print_wiring(walk, node->child);
        walk->select = outer;
        if(selected != NULL && strcmp(node->name, "select") == 0) {
          print_set(printer, node->var, selected->name,
            binding_value(printer, context_of(walk), selected->key, selected->path, selected->negate), selected->negate);
        }
        break;
      }
      case VIEW_VALUE: {
        if(node->is != NULL) {
          // true or false, as text, set again when the state changes. A
          // part's was declared, and noted, before the function that makes
          // the part.
          const char* text = node->text;
          if(!walk->in_part) {
            text = view_name(printer, walk->view, "isText");
            add_is_binding(walk, node->is, node->negate, text, NULL);
          }
          const char* initial = is_initial(walk, node->is, node->negate);
          bool known = strcmp(initial, "true") == 0 || strcmp(initial, "false") == 0;
          js_builder_line(jsb, known ? "%s%s = document.createTextNode('%s');" : "%s%s = document.createTextNode(String(%s));",
            walk->in_part ? "" : "const ", text, initial);
          js_builder_line(jsb, "%s.replaceWith(%s);", node->var, text);
          break;
        }
        const char* key = node->name;
        const char* shown = binding_text(printer, context_of(walk), key, node->path, node->negate);
        if(shows_list(walk->lists, node)) {
          if(!show_list_once(walk, node)) {
            break;
          }
          // In a part, its marker is the factory's variable, declared
          // before the part is made, which an append reaches once it is.
          node->in_part = walk->in_part;
          js_builder_open(jsb, "for(const %s of %s.%s ?? []) {", printer->actor, context_of(walk), key);
          js_builder_line(jsb, "%s.before(...%s.%s);", node->var, printer->actor, printer->nodes);
          js_builder_close(jsb, "}");
        } else if(shows_kept(walk->lists, walk->kept, node)) {
          if(!show_kept_once(walk, node)) {
            break;
          }
          // The machine whose view is shown is kept, so an assign of the
          // key can take its nodes out. In a part, it and the marker are
          // the factory's variables, declared before the part is made.
          if(walk->in_part) {
            js_builder_line(jsb, "%s = %s.%s;", node->text, context_of(walk), key);
          } else {
            node->text = view_name(printer, walk->view, printer_concat(printer, key, "Shown"));
            js_builder_line(jsb, "let %s = %s.%s;", node->text, context_of(walk), key);
          }
          js_builder_open(jsb, "if(%s) {", node->text);
          js_builder_line(jsb, "%s.before(...%s.%s);", node->var, node->text, printer->nodes);
          js_builder_close(jsb, "}");
        } else if(str_set_contains(walk->assigned, key)) {
          // Assigned, so its text node is kept, to change. A part's was
          // declared, and named, before the function that makes the part.
          const char* text = walk->in_part ? node->text : add_text(walk, node);
          js_builder_line(jsb, "%s%s = document.createTextNode(%s);", walk->in_part ? "" : "const ", text,
            node->negate ? printer_concat(printer, printer_concat(printer, "String(", shown), ")") : shown);
          js_builder_line(jsb, "%s.replaceWith(%s);", node->var, text);
        } else {
          // Nothing assigns it, so its text is put in once.
          js_builder_line(jsb, node->negate ? "%s.replaceWith(String(%s));" : "%s.replaceWith(%s);", node->var, shown);
        }
        break;
      }
      case VIEW_PART: {
        if(walk->in_part) {
          printer_warn_at(printer, node->start, "A part of a view can't have parts of its own.\n");
          break;
        }
        break;
      }
      case VIEW_TEXT:
        break;
    }
  }
}

// Call visit with each list of actions of the states: their entry and
// exit actions and each transition's.
static void visit_transitions(Printer* printer, TransitionNode* transition, void (*visit)(Printer*, TransitionAction*, void*), void* data) {
  for(; transition != NULL; transition = transition->next) {
    visit(printer, transition->action, data);
  }
}

static void visit_actions(Printer* printer, JSState* state, void (*visit)(Printer*, TransitionAction*, void*), void* data) {
  for(; state != NULL; state = state->next) {
    StateNode* node = state->node;
    if(node->entry != NULL) {
      visit(printer, node->entry->action, data);
    }
    if(node->exit != NULL) {
      visit(printer, node->exit->action, data);
    }
    visit_transitions(printer, node->event_transition, visit, data);
    visit_transitions(printer, node->immediate_transition, visit, data);
    visit_transitions(printer, node->delay_transition, visit, data);
    if(node->invoke != NULL) {
      visit_transitions(printer, node->invoke->event_transition, visit, data);
    }
    visit_actions(printer, state->child, visit, data);
  }
}

typedef struct SpawnKeys {
  StrSet* lists;
  StrSet* kept;
} SpawnKeys;

// Collect the keys a machine's actions append to, and the ones they spawn
// one machine into.
static void collect_actions(Printer* printer, TransitionAction* action, void* data) {
  SpawnKeys* keys = data;
  for(; action != NULL; action = action->next) {
    AssignExpression* assign = printer_action_spawn(printer, action);
    if(assign != NULL) {
      str_set_add(assign->append ? keys->lists : keys->kept, assign->key);
    }
  }
}

static void collect_lists(Printer* printer, JSState* state, StrSet* lists, StrSet* kept) {
  SpawnKeys keys = { .lists = lists, .kept = kept };
  visit_actions(printer, state, collect_actions, &keys);
}

/*
 * Hydration on the DOM. A machine that adopts takes the nodes the server
 * rendered, in its hydrate option, and finds what changes in them the way
 * a machine that makes its own finds them in its clone, except that each
 * key's text, list and part is between <!--[--> and <!--]--> markers, and
 * so has no fixed number of nodes: the walk goes on from its end. A key's
 * text node is kept; a list's machines, a kept machine and a state's part
 * are cleared, to be made again as the machine starts. Nothing is set that the server
 * already rendered.
 */

static void find_regions(Printer* printer, ViewNode* node, StrSet* lists, StrSet* kept, AdoptNeeds* needs) {
  for(; node != NULL; node = node->next) {
    if(node->type == VIEW_PART || (node->type == VIEW_VALUE && shows_machines(lists, kept, node))) {
      needs->clear = true;
    } else if(node->type == VIEW_VALUE) {
      needs->claim = true;
    }
    find_regions(printer, node->child, lists, kept, needs);
  }
}

static bool any_part(JSState* state) {
  for(; state != NULL; state = state->next) {
    if(state->part_var != NULL || any_part(state->child)) {
      return true;
    }
  }
  return false;
}

// Whether nodes have set:html, on a key in assigned if it isn't NULL.
static bool any_html(ViewNode* node, StrSet* assigned) {
  for(; node != NULL; node = node->next) {
    for(ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
      if(attribute->html && (assigned == NULL || str_set_contains(assigned, attribute->key))) {
        return true;
      }
    }
    if(any_html(node->child, assigned)) {
      return true;
    }
  }
  return false;
}

static bool any_part_html(JSState* state) {
  for(; state != NULL; state = state->next) {
    if((state->part_var != NULL && any_html(state->node->part, NULL)) || any_part_html(state->child)) {
      return true;
    }
  }
  return false;
}

static void find_adopt_needs(Printer* printer, AdoptNeeds* needs) {
  for(JSMachine* machine = printer->machines; machine != NULL; machine = machine->next) {
    if(machine->view == NULL) {
      continue;
    }
    if(!machine->adopts || any_part(machine->states)) {
      needs->template = true;
    }
    if(any_html(machine->node->view, machine->adopts ? &machine->interface->key_set : NULL) || any_part_html(machine->states)) {
      needs->html = true;
    }
    if(machine->adopts) {
      StrSet lists;
      StrSet kept;
      str_set_init(&lists, printer->arena);
      str_set_init(&kept, printer->arena);
      collect_lists(printer, machine->states, &lists, &kept);
      find_regions(printer, machine->node->view, &lists, &kept, needs);
    }
  }
}

// Whether an element has an attribute bound to a key the machine assigns.
static bool binds_assigned(Walk* walk, ViewNode* node) {
  return has_assigned_attribute(walk, node);
}

static bool listens(ViewNode* node) {
  for(ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
    if(attribute->event != NULL) {
      return true;
    }
  }
  return false;
}

// Whether the adopting walk has to find node: it changes, listens, is a
// list, a kept machine or a part, or is on the way to one of those.
static bool adopt_needs_var(Walk* walk, ViewNode* node) {
  switch(node->type) {
    case VIEW_PART:
      return true;
    case VIEW_VALUE:
      return node->is != NULL || shows_machines(walk->lists, walk->kept, node) || str_set_contains(walk->assigned, node->name);
    case VIEW_TEXT:
      return false;
    case VIEW_ELEMENT:
      break;
  }
  if(listens(node) || binds_assigned(walk, node) || content_value(node) != NULL || has_ref(node)) {
    return true;
  }
  for(ViewNode* child = node->child; child != NULL; child = child->next) {
    if(adopt_needs_var(walk, child)) {
      return true;
    }
  }
  return false;
}

static void print_adopt_walk(Walk* walk, const char* parent, ViewNode* children) {
  Printer* printer = walk->printer;
  JSBuilder* jsb = printer->jsb;
  ViewNode* last = NULL;
  for(ViewNode* child = children; child != NULL; child = child->next) {
    if(adopt_needs_var(walk, child)) {
      last = child;
    }
  }
  if(last == NULL) {
    return;
  }
  // The expression for the node the loop is at.
  const char* path = printer_concat(printer, parent, ".firstChild");
  for(ViewNode* child = children; child != NULL; child = child->next) {
    bool needed = adopt_needs_var(walk, child);
    const char* next = NULL;
    switch(child->type) {
      case VIEW_ELEMENT: {
        if(needed) {
          child->var = view_name(printer, walk->view, tag_name(printer, child->name));
          js_builder_line(jsb, "const %s = %s;", child->var, path);
          path = child->var;
        }
        next = printer_concat(printer, path, ".nextSibling");
        break;
      }
      case VIEW_TEXT: {
        next = printer_concat(printer, path, ".nextSibling");
        break;
      }
      case VIEW_VALUE: {
        if(shows_machines(walk->lists, walk->kept, child)) {
          child->var = view_name(printer, walk->view, printer_concat(printer, child->name, "End"));
          js_builder_line(jsb, "const %s = %s(%s);", child->var, printer->clear_region, path);
          next = printer_concat(printer, child->var, ".nextSibling");
        } else if(needed && child->is != NULL) {
          // The text node of true or false, then the <!--]-->.
          child->var = view_name(printer, walk->view, "isText");
          add_is_binding(walk, child->is, child->negate, child->var, NULL);
          js_builder_line(jsb, "const %s = %s(%s);", child->var, printer->claim_text, path);
          next = printer_concat(printer, child->var, ".nextSibling.nextSibling");
        } else if(needed) {
          // Its text node, then the <!--]-->.
          child->var = add_text(walk, child);
          js_builder_line(jsb, "const %s = %s(%s);", child->var, printer->claim_text, path);
          next = printer_concat(printer, child->var, ".nextSibling.nextSibling");
        } else {
          // Nothing changes it, but the walk goes past it.
          next = printer_concat(printer, printer_concat(printer, printer_concat(printer, printer->claim_text, "("), path), ").nextSibling.nextSibling");
        }
        break;
      }
      case VIEW_PART: {
        child->var = view_name(printer, walk->view, printer_concat(printer, child->name, "Slot"));
        js_builder_line(jsb, "const %s = %s(%s);", child->var, printer->clear_region, path);
        next = printer_concat(printer, child->var, ".nextSibling");
        break;
      }
    }
    if(child == last) {
      break;
    }
    path = next;
  }
  for(ViewNode* child = children; child != NULL; child = child->next) {
    if(child->type == VIEW_ELEMENT && child->var != NULL) {
      print_adopt_walk(walk, child->var, child->child);
    }
    if(child == last) {
      break;
    }
  }
}

// After the walk: the listeners, the bindings that assigns change, and
// the lists and kept machines shown again.
static void print_adopt_wiring(Walk* walk, ViewNode* node) {
  Printer* printer = walk->printer;
  JSBuilder* jsb = printer->jsb;
  for(; node != NULL; node = node->next) {
    if(node->type == VIEW_ELEMENT) {
      for(ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
        if(attribute->event != NULL && node->var != NULL) {
          js_builder_line(jsb, "%s.addEventListener('%s', data => machine.send({ type: '%s', data }));",
            node->var, attribute->dom_event, attribute->event);
        } else if(attribute->html && node->var != NULL && str_set_contains(walk->assigned, attribute->key)) {
          // The server rendered its HTML, which stays until the key is
          // assigned.
          add_binding(walk, attribute->key, attribute->path, false, node->var, NULL)->html = true;
        } else if(attribute->is != NULL && node->var != NULL) {
          // The server rendered it for the state then; it is set again when
          // the state changes.
          add_is_binding(walk, attribute->is, attribute->negate, node->var, attribute->name);
        } else if(attribute->key != NULL && node->var != NULL && str_set_contains(walk->assigned, attribute->key)) {
          add_binding(walk, attribute->key, attribute->path, attribute->negate, node->var, attribute->name);
        } else if(attribute->parts != NULL && node->var != NULL) {
          // The server rendered it; it is set again when a key in it is.
          add_mixed_bindings(walk, node->var, attribute);
        }
      }
      ViewNode* outer = walk->select;
      if(content_value(node) != NULL && strcmp(node->name, "select") == 0) {
        walk->select = node;
      }
      print_adopt_wiring(walk, node->child);
      walk->select = outer;
      // The server rendered a textarea's value as its text and marked a
      // select's option, but the property is what counts, and a select's
      // options may be a list, made again just now.
      const ViewAttribute* value = content_value(node);
      if(value != NULL && node->var != NULL) {
        print_set(printer, node->var, value->name,
          binding_value(printer, context_of(walk), value->key, value->path, value->negate), value->negate);
      }
    } else if(node->type == VIEW_VALUE && node->var != NULL && shows_list(walk->lists, node)) {
      if(!show_list_once(walk, node)) {
        continue;
      }
      js_builder_open(jsb, "for(const %s of context.%s ?? []) {", printer->actor, node->name);
      js_builder_line(jsb, "%s.before(...%s.%s);", node->var, printer->actor, printer->nodes);
      js_builder_close(jsb, "}");
    } else if(node->type == VIEW_VALUE && node->var != NULL && shows_kept(walk->lists, walk->kept, node)) {
      if(!show_kept_once(walk, node)) {
        continue;
      }
      node->text = view_name(printer, walk->view, printer_concat(printer, node->name, "Shown"));
      js_builder_line(jsb, "let %s = context.%s;", node->text, node->name);
      js_builder_open(jsb, "if(%s) {", node->text);
      js_builder_line(jsb, "%s.before(...%s.%s);", node->var, node->text, printer->nodes);
      js_builder_close(jsb, "}");
    }
  }
}

static void print_adopt_setup(Walk* walk, ViewNode* nodes) {
  Printer* printer = walk->printer;
  JSBuilder* jsb = printer->jsb;
  if(!walk->view->live_nodes) {
    js_builder_line(jsb, "const %s = [...%s.childNodes];", printer->nodes, printer->hydrate_option);
  }
  print_adopt_walk(walk, printer->hydrate_option, nodes);
  print_adopt_wiring(walk, nodes);
}

// A state's part: the let for its nodes, and the function that makes them.
static void print_part_makers(Walk* walk, JSState* state) {
  Printer* printer = walk->printer;
  JSBuilder* jsb = printer->jsb;
  for(; state != NULL; state = state->next) {
    if(state->part_var != NULL) {
      ViewNode* nodes = state->node->part;
      walk->in_part = true;
      declare_part_texts(walk, nodes);
      js_builder_line(jsb, "let %s;", state->part_var);
      // A list (or a kept machine) at its top level adds and takes out
      // nodes there, so the part is kept as its fragment, from its first
      // node, and put back in it when the state is left (see
      // printer_print_part_exit). If it starts with the list, a <!> marks
      // the start.
      bool live = false;
      for(ViewNode* node = nodes; node != NULL; node = node->next) {
        if(node->type == VIEW_VALUE && shows_machines(walk->lists, walk->kept, node)) {
          live = true;
        }
      }
      bool anchor = live && nodes->type == VIEW_VALUE && shows_machines(walk->lists, walk->kept, nodes);
      if(live) {
        state->part_start = view_name(printer, walk->view, printer_concat(printer, state->part_var, "Start"));
        js_builder_line(jsb, "let %s;", state->part_start);
      }
      js_builder_open(jsb, "function %s() {", state->part_make);
      js_builder_line(jsb, "%s ?\?= %s(%s);", state->part_template, printer->template,
        anchored_markup_string(printer, nodes, anchor));
      js_builder_line(jsb, "const part = %s.cloneNode(true);", state->part_template);
      if(anchor) {
        js_builder_line(jsb, "%s = part.firstChild;", state->part_start);
        print_walk_from(walk, printer_concat(printer, state->part_start, ".nextSibling"), nodes);
      } else {
        print_walk(walk, "part", nodes);
      }
      print_wiring(walk, nodes);
      if(live) {
        if(!anchor) {
          js_builder_line(jsb, "%s = part.firstChild;", state->part_start);
        }
        js_builder_line(jsb, "return part;");
      } else {
        js_builder_line(jsb, "return [...part.childNodes];");
      }
      js_builder_close(jsb, "}");
      walk->in_part = false;
    }
    print_part_makers(walk, state->child);
  }
}

/*
 * The ssr target. A machine's view is the string render() returns, made
 * from its state and context when it is called: one template literal, with
 * each key's text escaped, each machine of a list rendered, and the one a
 * key keeps, and a state's part written while the machine is in the state.
 */

// Text of the view as it is in a template literal.
static void add_literal(StrBuilder* sb, const char* text) {
  for(const char* c = text; *c != '\0'; c++) {
    if(*c == '\\' || *c == '`' || (*c == '$' && c[1] == '{')) {
      str_builder_add_char(sb, '\\');
    }
    str_builder_add_char(sb, *c);
  }
}

// Text of a mixed attribute, as it is in the template literal of a
// double-quoted attribute: escaped as escape() does at run time.
static void add_attribute_text(StrBuilder* sb, const char* text) {
  StrBuilder* html = str_builder_create();
  for(const char* c = text; *c != '\0'; c++) {
    if(*c == '&' || *c == '<' || *c == '>' || *c == '"') {
      str_builder_add_format(html, "&#%d;", *c);
    } else {
      str_builder_add_char(html, *c);
    }
  }
  add_template_text(sb, str_builder_peek(html));
  str_builder_destroy(html);
}

typedef struct Render {
  Printer* printer;
  JSMachine* machine;
  StrSet* lists;
  StrSet* kept;
  bool in_part;
  // Inside a <select value={key}>, what it reads, as JavaScript: its
  // options are marked selected by it. In a machine whose view is
  // options, the parameter of its render() that a list in a select
  // passes, which is undefined otherwise: selected_param says so.
  const char* selected;
  bool selected_param;
} Render;

// A string as a JavaScript string literal, in single quotes.
static void add_js_string(StrBuilder* sb, const char* text, size_t len) {
  str_builder_add_char(sb, '\'');
  for(size_t i = 0; i < len; i++) {
    char c = text[i];
    if(c == '\\' || c == '\'') {
      str_builder_add_char(sb, '\\');
      str_builder_add_char(sb, c);
    } else if(c == '\n') {
      str_builder_add_str(sb, "\\n");
    } else {
      str_builder_add_char(sb, c);
    }
  }
  str_builder_add_char(sb, '\'');
}

static bool is_html_space(char c) {
  return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f';
}

// An option's value as a JavaScript string, or NULL when it can't be known
// without decoding the markup (it has a character reference in it). It is
// its value attribute, or else its text with the spaces collapsed.
static const char* option_value(Printer* printer, const ViewNode* option) {
  for(const ViewAttribute* attribute = option->attributes; attribute != NULL; attribute = attribute->next) {
    if(attribute->event != NULL || strcmp(attribute->name, "value") != 0) {
      continue;
    }
    if(attribute->key != NULL) {
      const char* value = binding_text(printer, "machine.context", attribute->key, attribute->path, attribute->negate);
      return printer_concat(printer, printer_concat(printer, "String(", value), ")");
    }
    if(attribute->parts != NULL) {
      return mixed_value(printer, "machine.context", attribute);
    }
    const char* written = attribute->value != NULL ? attribute->value : "\"\"";
    if(strchr(written, '&') != NULL) {
      return NULL;
    }
    StrBuilder* sb = str_builder_create();
    // Without its quotes.
    add_js_string(sb, written + 1, strlen(written) - 2);
    const char* value = arena_strdup(printer->arena, str_builder_peek(sb));
    str_builder_destroy(sb);
    return value;
  }
  const ViewNode* child = option->child;
  if(child == NULL) {
    return "''";
  }
  if(child->next != NULL) {
    return NULL;
  }
  if(child->type == VIEW_VALUE && child->is != NULL) {
    return NULL;
  }
  if(child->type == VIEW_VALUE) {
    const char* value = binding_text(printer, "machine.context", child->name, child->path, child->negate);
    return printer_concat(printer, printer_concat(printer, "String(", value), ").trim()");
  }
  if(child->type != VIEW_TEXT || strchr(child->text, '&') != NULL) {
    return NULL;
  }
  StrBuilder* text = str_builder_create();
  bool space = false;
  for(const char* c = child->text; *c != '\0'; c++) {
    if(is_html_space(*c)) {
      space = str_builder_peek(text)[0] != '\0';
      continue;
    }
    if(space) {
      str_builder_add_char(text, ' ');
      space = false;
    }
    str_builder_add_char(text, *c);
  }
  StrBuilder* sb = str_builder_create();
  const char* collapsed = str_builder_peek(text);
  add_js_string(sb, collapsed, strlen(collapsed));
  const char* value = arena_strdup(printer->arena, str_builder_peek(sb));
  str_builder_destroy(sb);
  str_builder_destroy(text);
  return value;
}

// Whether an element has an attribute called name bound to a key.
static bool binds(const ViewNode* node, const char* name) {
  for(const ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
    if((attribute->key != NULL || attribute->is != NULL) && strcmp(attribute->name, name) == 0) {
      return true;
    }
  }
  return false;
}

static void add_render(Render* render, StrBuilder* sb, ViewNode* node);

// is(...) on the server, as JavaScript: the state the machine, or the one
// kept in the key, is in as it renders.
static const char* render_is(Render* render, const IsExpression* is, bool negate) {
  Printer* printer = render->printer;
  return printer_is_test(printer, render->machine, is, printer_is_state(printer, is, "machine.context"), negate);
}

// Whether the machine is in state: in it, or in one of its children.
static void add_in_state(StrBuilder* sb, JSState* state) {
  if(state->child == NULL) {
    str_builder_add_format(sb, "machine.state === '%s'", state->path);
  } else {
    str_builder_add_format(sb, "(machine.state === '%s' || machine.state.startsWith('%s.'))", state->path, state->path);
  }
}

// The parts of the states named name, each written while its state is.
static void add_parts(Render* render, StrBuilder* sb, JSState* state, const char* name) {
  for(; state != NULL; state = state->next) {
    StateNode* node = state->node;
    if(node->part_name != NULL && strcmp(node->part_name, name) == 0) {
      str_builder_add_str(sb, "${");
      add_in_state(sb, state);
      str_builder_add_str(sb, " ? `");
      render->in_part = true;
      add_render(render, sb, node->part);
      render->in_part = false;
      str_builder_add_str(sb, "` : ''}");
    }
    add_parts(render, sb, state->child, name);
  }
}

static void add_render(Render* render, StrBuilder* sb, ViewNode* node) {
  Printer* printer = render->printer;
  for(; node != NULL; node = node->next) {
    switch(node->type) {
      case VIEW_ELEMENT: {
        str_builder_add_format(sb, "<%s", node->name);
        const ViewAttribute* content = content_value(node);
        // An option of a select whose value is bound is selected by it.
        bool chosen = render->selected != NULL && strcmp(node->name, "option") == 0 && !binds(node, "selected");
        for(ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
          if(attribute->event != NULL || attribute->ref != NULL || attribute->html || attribute == content ||
             (chosen && attribute->key == NULL && strcmp(attribute->name, "selected") == 0)) {
            continue;
          }
          if(attribute->parts != NULL) {
            // Always there: its text, escaped, and each key's.
            str_builder_add_format(sb, " %s=\"", attribute->name);
            for(const AttributePart* part = attribute->parts; part != NULL; part = part->next) {
              if(part->text != NULL) {
                add_attribute_text(sb, part->text);
              } else {
                str_builder_add_format(sb, "${%s(%s)}", printer->escape,
                  binding_value(printer, "machine.context", part->key, part->path, false));
              }
            }
            str_builder_add_char(sb, '"');
            continue;
          }
          if(attribute->is != NULL) {
            if(strcmp(attribute->name, "indeterminate") != 0) {
              str_builder_add_format(sb, "${%s('%s', %s)}", printer->attr, attribute->name, render_is(render, attribute->is, attribute->negate));
            }
            continue;
          }
          if(attribute->key != NULL) {
            const char* name = attribute->name;
            if(strcmp(name, "indeterminate") == 0) {
              // Only a property; HTML has no attribute for it.
              continue;
            }
            const char* value = binding_value(printer, "machine.context", attribute->key, attribute->path, attribute->negate);
            if(strcmp(name, "value") == 0) {
              str_builder_add_format(sb, "${%s('value', %s)}", printer->attr,
                binding_text(printer, "machine.context", attribute->key, attribute->path, attribute->negate));
            } else if(is_property(name) && !attribute->negate) {
              str_builder_add_format(sb, "${%s('%s', !!%s)}", printer->attr, name, value);
            } else {
              str_builder_add_format(sb, "${%s('%s', %s)}", printer->attr, name, value);
            }
            continue;
          }
          str_builder_add_char(sb, ' ');
          add_literal(sb, attribute->name);
          if(attribute->value != NULL) {
            str_builder_add_char(sb, '=');
            add_literal(sb, attribute->value);
          }
        }
        if(chosen) {
          const char* option = option_value(printer, node);
          if(option != NULL) {
            str_builder_add_format(sb, "${%s('selected', %s%sString(%s ?? '') === %s)}", printer->attr,
              render->selected_param ? render->selected : "", render->selected_param ? " !== undefined && " : "",
              render->selected, option);
          }
        }
        str_builder_add_char(sb, '>');
        const ViewAttribute* html = NULL;
        for(const ViewAttribute* attribute = node->attributes; attribute != NULL; attribute = attribute->next) {
          if(attribute->html) {
            html = attribute;
          }
        }
        if(html != NULL) {
          // Its content is the key's HTML. It needs no markers for
          // hydration: the element is found, and its content set again
          // as a whole.
          StrBuilder* shown = str_builder_create();
          str_builder_add_str(shown, html->key);
          for(const PathStep* step = html->path; step != NULL; step = step->next) {
            str_builder_add_format(shown, ".%s", step->name);
          }
          str_builder_add_format(sb, "${%s(%s, '%s')}</%s>", printer->html,
            binding_value(printer, "machine.context", html->key, html->path, false), str_builder_peek(shown), node->name);
          str_builder_destroy(shown);
        } else if(!is_void(node->name)) {
          const char* value = content != NULL
                                ? binding_value(printer, "machine.context", content->key, content->path, content->negate)
                                : NULL;
          if(value != NULL && strcmp(node->name, "textarea") == 0) {
            // Its value is its text, after a line break, which the HTML
            // parser drops, so that one the value starts with is kept.
            str_builder_add_format(sb, "\\n${%s(%s)}", printer->escape, value);
          } else {
            // What chooses the options inside: the select's value, or for
            // an optgroup, what chooses it; nothing else.
            const char* outer = render->selected;
            bool outer_param = render->selected_param;
            if(value != NULL) {
              render->selected = value;
              render->selected_param = false;
            } else if(strcmp(node->name, "optgroup") != 0) {
              render->selected = NULL;
              render->selected_param = false;
            }
            add_render(render, sb, node->child);
            render->selected = outer;
            render->selected_param = outer_param;
          }
          str_builder_add_format(sb, "</%s>", node->name);
        }
        break;
      }
      case VIEW_TEXT: {
        add_literal(sb, node->text);
        break;
      }
      case VIEW_VALUE: {
        // For hydration each place that changes is between <!--[--> and
        // <!--]-->, so the browser can find it, and its text stays apart
        // from the text around it.
        if(printer->hydrate) {
          str_builder_add_str(sb, "<!--[-->");
        }
        if(node->is != NULL) {
          str_builder_add_format(sb, "${%s}", render_is(render, node->is, node->negate));
        } else if(shows_list(render->lists, node)) {
          // In a select, each machine is told its value, to mark its option.
          str_builder_add_format(sb, "${(machine.context.%s ?? []).map(%s => %s.%s(%s)).join('')}",
            node->name, printer->actor, printer->actor, "render", render->selected != NULL ? render->selected : "");
        } else if(shows_kept(render->lists, render->kept, node)) {
          // The machine the key keeps renders its own, and a key that
          // holds nothing shows nothing.
          str_builder_add_format(sb, "${machine.context.%s?.render(%s) ?? ''}", node->name,
            render->selected != NULL ? render->selected : "");
        } else {
          str_builder_add_format(sb, "${%s(%s)}", printer->escape,
            binding_value(printer, "machine.context", node->name, node->path, node->negate));
        }
        if(printer->hydrate) {
          str_builder_add_str(sb, "<!--]-->");
        }
        break;
      }
      case VIEW_PART: {
        if(render->in_part) {
          printer_warn_at(printer, node->start, "A part of a view can't have parts of its own.\n");
          break;
        }
        if(printer->hydrate) {
          str_builder_add_str(sb, "<!--[-->");
        }
        add_parts(render, sb, render->machine->states, node->name);
        if(printer->hydrate) {
          str_builder_add_str(sb, "<!--]-->");
        }
        break;
      }
    }
  }
}

static void print_render(Printer* printer, JSMachine* machine) {
  StrSet lists;
  StrSet kept;
  str_set_init(&lists, printer->arena);
  str_set_init(&kept, printer->arena);
  collect_lists(printer, machine->states, &lists, &kept);
  Render render = {
    .printer = printer,
    .machine = machine,
    .lists = &lists,
    .kept = &kept,
  };
  if(machine->view->option_param) {
    render.selected = "selected";
    render.selected_param = true;
  }
  StrBuilder* sb = str_builder_create();
  add_render(&render, sb, machine->node->view);
  JSBuilder* jsb = printer->jsb;
  js_builder_line(jsb, "// The view as HTML, from the machine's state and context now.");
  if(machine->view->option_param) {
    js_builder_line(jsb, "// In a select's list, selected is the select's value.");
    js_builder_open(jsb, "function %s(selected%s)%s {", printer->render, printer->ts ? "?: unknown" : "", printer->ts ? ": string" : "");
  } else {
    js_builder_open(jsb, "function %s()%s {", printer->render, printer->ts ? ": string" : "");
  }
  js_builder_line(jsb, "return `%s`;", str_builder_peek(sb));
  js_builder_close(jsb, "}");
  js_builder_blank(jsb);
  str_builder_destroy(sb);
}

// The machine's refs, which its host functions get: each element named
// with ref:, or null for one in a part, until the part is put in, and for
// every one on a server.
static void print_refs(Printer* printer, JSView* view) {
  if(view->refs == NULL) {
    return;
  }
  JSBuilder* jsb = printer->jsb;
  js_builder_add_indent(jsb);
  js_builder_add_format(jsb, "const %s%s = { ", printer->refs, printer_any(printer));
  for(JSViewRef* ref = view->refs; ref != NULL; ref = ref->next) {
    const char* value = !printer->ssr && ref->state == NULL && ref->element->var != NULL ? ref->element->var : "null";
    js_builder_add_format(jsb, "%s%s: %s", ref != view->refs ? ", " : "", ref->name, value);
  }
  js_builder_add_str(jsb, " };\n");
}

// Set a binding to is again, from state, what the state is read from.
static void print_is_set(Printer* printer, JSMachine* machine, const JSViewIs* binding, const char* state) {
  const char* test = printer_is_test(printer, machine, binding->is, state, binding->negate);
  if(binding->attribute != NULL) {
    print_set(printer, binding->var, binding->attribute, test, true);
  } else {
    js_builder_line(printer->jsb, "%s.data = String(%s);", binding->var, test);
  }
}

// The bindings to is(key, ...), or to the machine's own state for key
// NULL, set again. Those of a part are checked for, as the part may not
// be made yet: once for each node that has them.
static void print_is_sets(Printer* printer, JSMachine* machine, const char* key, const char* state) {
  JSBuilder* jsb = printer->jsb;
  const char* guard = NULL;
  for(const JSViewIs* binding = machine->view->is_bindings; binding != NULL; binding = binding->next) {
    const char* other = binding->is->key;
    if(key == NULL ? other != NULL : other == NULL || strcmp(key, other) != 0) {
      continue;
    }
    const char* needs = binding->in_part ? binding->var : NULL;
    if(guard != NULL && (needs == NULL || strcmp(needs, guard) != 0)) {
      js_builder_close(jsb, "}");
      guard = NULL;
    }
    if(needs != NULL && guard == NULL) {
      js_builder_open(jsb, "if(%s) {", needs);
      guard = needs;
    }
    print_is_set(printer, machine, binding, state);
  }
  if(guard != NULL) {
    js_builder_close(jsb, "}");
  }
}

static JSViewWatch* find_watch(JSView* view, const char* key) {
  for(JSViewWatch* watch = view->watches; watch != NULL; watch = watch->next) {
    if(strcmp(watch->key, key) == 0) {
      return watch;
    }
  }
  return NULL;
}

// The functions that set the bindings to is(...) again: showState for the
// machine's own state, called whenever it is set, and for each kept
// machine's, one that the machine calls when it changes (it is subscribed
// to), and this one calls when another machine is kept in the key and
// before it handles an event, so that its view is current by then. That
// one compares the state with the one it last showed, as a machine can
// change state without this one knowing.
static void print_is_functions(Printer* printer, JSMachine* machine) {
  JSView* view = machine->view;
  JSBuilder* jsb = printer->jsb;
  bool own = false;
  JSViewWatch** tail = &view->watches;
  for(const JSViewIs* binding = view->is_bindings; binding != NULL; binding = binding->next) {
    const char* key = binding->is->key;
    if(key == NULL) {
      own = true;
      continue;
    }
    if(find_watch(view, key) != NULL) {
      continue;
    }
    JSViewWatch* watch = ARENA_NEW(printer->arena, JSViewWatch);
    watch->key = key;
    const char* name = printer_capitalize(printer, key);
    watch->show = view_name(printer, view, printer_concat(printer, printer_concat(printer, "show", name), "State"));
    watch->last = view_name(printer, view, printer_concat(printer, key, "State"));
    watch->unsubscribe = view_name(printer, view, printer_concat(printer, key, "Unsubscribe"));
    *tail = watch;
    tail = &watch->next;
  }
  if(own) {
    view->show_state = view_name(printer, view, "showState");
    js_builder_line(jsb, "// What shows the machine's state, set again whenever it changes.");
    js_builder_open(jsb, "function %s() {", view->show_state);
    print_is_sets(printer, machine, NULL, "machine.state");
    js_builder_close(jsb, "}");
  }
  if(view->watches == NULL) {
    return;
  }
  const char* state = view_name(printer, view, "state");
  for(JSViewWatch* watch = view->watches; watch != NULL; watch = watch->next) {
    js_builder_line(jsb, "// What shows the state of the machine kept in %s, set again when it changes.", watch->key);
    js_builder_line(jsb, "let %s%s = context.%s?.state;", watch->last, printer_any(printer), watch->key);
    js_builder_line(jsb, "let %s%s = context.%s?.subscribe(%s);", watch->unsubscribe, printer_any(printer), watch->key, watch->show);
    js_builder_open(jsb, "function %s() {", watch->show);
    js_builder_line(jsb, "const %s = machine.context.%s?.state;", state, watch->key);
    js_builder_open(jsb, "if(%s === %s) {", state, watch->last);
    js_builder_line(jsb, "return;");
    js_builder_close(jsb, "}");
    js_builder_line(jsb, "%s = %s;", watch->last, state);
    print_is_sets(printer, machine, watch->key, state);
    js_builder_close(jsb, "}");
  }
}

void printer_print_view_state(Printer* printer) {
  JSView* view = printer->machine != NULL ? printer->machine->view : NULL;
  if(view == NULL || printer->ssr || view->show_state == NULL) {
    return;
  }
  js_builder_line(printer->jsb, "%s();", view->show_state);
}

void printer_print_view_sync(Printer* printer) {
  JSView* view = printer->machine != NULL ? printer->machine->view : NULL;
  if(view == NULL || printer->ssr) {
    return;
  }
  for(JSViewWatch* watch = view->watches; watch != NULL; watch = watch->next) {
    js_builder_line(printer->jsb, "%s();", watch->show);
  }
}

void printer_print_view_setup(Printer* printer, JSMachine* machine) {
  JSView* view = machine->view;
  if(view == NULL) {
    return;
  }
  if(printer->ssr) {
    print_render(printer, machine);
    print_refs(printer, view);
    if(view->refs != NULL) {
      js_builder_blank(printer->jsb);
    }
    return;
  }
  JSBuilder* jsb = printer->jsb;
  StrSet lists;
  StrSet kept;
  str_set_init(&lists, printer->arena);
  str_set_init(&kept, printer->arena);
  collect_lists(printer, machine->states, &lists, &kept);
  Walk walk = {
    .printer = printer,
    .machine = machine,
    .view = view,
    .assigned = &machine->interface->key_set,
    .lists = &lists,
    .kept = &kept,
  };
  ViewNode* nodes = machine->node->view;

  // A view whose top level has a key's text, a list, a kept machine or a
  // part has top-level nodes that come and go, so they are read when asked
  // for (home#20).
  view->live_nodes = false;
  for(ViewNode* node = nodes; node != NULL; node = node->next) {
    if(node->type == VIEW_VALUE || node->type == VIEW_PART) {
      view->live_nodes = true;
    }
  }
  if(machine->adopts) {
    print_adopt_setup(&walk, nodes);
  } else if(view->live_nodes) {
    // From its first node to its last, which are fixed once the view is
    // made: a key's text node replaces its marker, and a list's machines,
    // a kept machine and a part go before theirs, so the last is fixed; but
    // a view that starts with one of those starts with a <!> to mark the
    // start.
    bool anchor = nodes->type == VIEW_PART || (nodes->type == VIEW_VALUE && shows_machines(&lists, &kept, nodes));
    js_builder_line(jsb, "%s ?\?= %s(%s);", view->template_var, printer->template,
      anchored_markup_string(printer, nodes, anchor));
    js_builder_line(jsb, "const %s = %s.cloneNode(true);", printer->dom, view->template_var);
    view->first_var = view_name(printer, view, "first");
    view->last_var = view_name(printer, view, "last");
    if(anchor) {
      js_builder_line(jsb, "const %s = %s.firstChild;", view->first_var, printer->dom);
      print_walk_from(&walk, printer_concat(printer, view->first_var, ".nextSibling"), nodes);
    } else {
      print_walk(&walk, printer->dom, nodes);
    }
    print_wiring(&walk, nodes);
    if(!anchor) {
      js_builder_line(jsb, "const %s = %s.firstChild;", view->first_var, printer->dom);
    }
    js_builder_line(jsb, "const %s = %s.lastChild;", view->last_var, printer->dom);
  } else {
    js_builder_line(jsb, "%s ?\?= %s(%s);", view->template_var, printer->template, markup_string(printer, nodes));
    js_builder_line(jsb, "const %s = %s.cloneNode(true);", printer->dom, view->template_var);
    js_builder_line(jsb, "const %s = [...%s.childNodes];", printer->nodes, printer->dom);
    print_walk(&walk, printer->dom, nodes);
    print_wiring(&walk, nodes);
  }

  print_part_makers(&walk, machine->states);
  print_is_functions(printer, machine);
  print_refs(printer, view);
  js_builder_blank(jsb);
}

// A list (or a kept machine) inside a <select value={key}> has changed its
// options, so the select's value is set again: the option it names may be
// new, or gone.
static void print_select_again(Printer* printer, ViewNode* end) {
  if(end == NULL || end->select == NULL) {
    return;
  }
  const ViewAttribute* value = content_value(end->select);
  print_set(printer, end->select->var, value->name,
    binding_value(printer, "machine.context", value->key, value->path, value->negate), value->negate);
}

void printer_print_view_assign(Printer* printer, const char* key, size_t appends) {
  JSView* view = printer->machine != NULL ? printer->machine->view : NULL;
  // On a server nothing changes: render() reads the context when called.
  if(view == NULL || key == NULL || printer->ssr) {
    return;
  }
  JSBuilder* jsb = printer->jsb;
  ViewNode* end = view->lists != NULL ? str_map_get(view->lists, key) : NULL;
  // A list in a part that isn't made yet is put in when it is.
  bool guarded = end != NULL && end->in_part && (appends > 0 || end->select != NULL);
  if(guarded) {
    js_builder_open(jsb, "if(%s) {", end->var);
  }
  if(appends > 0 && end != NULL) {
    // Machines were added at the end, so their views go at the end.
    if(appends == 1) {
      js_builder_line(jsb, "%s.before(...machine.context.%s.at(-1).%s);", end->var, key, printer->nodes);
    } else {
      js_builder_open(jsb, "for(const %s of machine.context.%s.slice(-%zu)) {", printer->actor, key, appends);
      js_builder_line(jsb, "%s.before(...%s.%s);", end->var, printer->actor, printer->nodes);
      js_builder_close(jsb, "}");
    }
  }
  print_select_again(printer, end);
  if(guarded) {
    js_builder_close(jsb, "}");
  }
  ViewNode* kept = view->kept != NULL ? str_map_get(view->kept, key) : NULL;
  if(kept != NULL) {
    // The machine the key keeps is shown in place of the one that was,
    // which may be the same one, or nothing. In a part that isn't made
    // yet, it is put in when it is.
    if(kept->in_part) {
      js_builder_open(jsb, "if(%s) {", kept->var);
    }
    js_builder_open(jsb, "for(const node of %s?.%s ?? []) {", kept->text, printer->nodes);
    js_builder_line(jsb, "node.remove();");
    js_builder_close(jsb, "}");
    js_builder_line(jsb, "%s = machine.context.%s;", kept->text, key);
    js_builder_open(jsb, "if(%s) {", kept->text);
    js_builder_line(jsb, "%s.before(...%s.%s);", kept->var, kept->text, printer->nodes);
    js_builder_close(jsb, "}");
    print_select_again(printer, kept);
    if(kept->in_part) {
      js_builder_close(jsb, "}");
    }
  }
  JSViewWatch* watch = view->watches != NULL ? find_watch(view, key) : NULL;
  if(watch != NULL) {
    // What shows the state of the machine the key keeps follows the one it
    // keeps now, which may be another, or nothing.
    js_builder_line(jsb, "%s?.();", watch->unsubscribe);
    js_builder_line(jsb, "%s = machine.context.%s?.subscribe(%s);", watch->unsubscribe, key, watch->show);
    js_builder_line(jsb, "%s();", watch->show);
  }
  // The bindings of a part are checked for, as the part may not be made
  // yet: once for each node that has them.
  const char* guard = NULL;
  for(JSViewText* text = view->texts; text != NULL; text = text->next) {
    if(strcmp(text->key, key) != 0) {
      continue;
    }
    const char* needs = text->in_part ? text->var : NULL;
    if(guard != NULL && (needs == NULL || strcmp(needs, guard) != 0)) {
      js_builder_close(jsb, "}");
      guard = NULL;
    }
    if(needs != NULL && guard == NULL) {
      js_builder_open(jsb, "if(%s) {", needs);
      guard = needs;
    }
    if(text->mixed != NULL) {
      // Once after a run, whichever of its keys the run assigns.
      if(printer->view_once == NULL || str_set_add(printer->view_once, printer_concat(printer, printer_concat(printer, text->var, " "), text->attribute))) {
        print_mixed_set(printer, text->var, text->mixed, "machine.context");
      }
    } else if(text->html) {
      js_builder_line(jsb, "%s(%s, %s);", printer->html, text->var, binding_value(printer, "machine.context", key, text->path, false));
    } else if(text->attribute != NULL) {
      print_set(printer, text->var, text->attribute, binding_value(printer, "machine.context", key, text->path, text->negate), text->negate);
    } else {
      js_builder_line(jsb, "%s.data = %s;", text->var, binding_text(printer, "machine.context", key, text->path, text->negate));
    }
  }
  if(guard != NULL) {
    js_builder_close(jsb, "}");
  }
}

bool printer_view_has_list(Printer* printer, const char* key) {
  return printer_view_list_end(printer, key) != NULL;
}

ViewNode* printer_view_list_end(Printer* printer, const char* key) {
  JSView* view = printer->machine != NULL ? printer->machine->view : NULL;
  return view != NULL && view->lists != NULL ? str_map_get(view->lists, key) : NULL;
}

// The refs of a state's part: its elements when it is put in, or null
// when it is taken out.
static void print_part_refs(Printer* printer, JSState* state, bool shown) {
  for(JSViewRef* ref = state->machine->view->refs; ref != NULL; ref = ref->next) {
    if(ref->state == state) {
      js_builder_line(printer->jsb, "%s.%s = %s;", printer->refs, ref->name, shown ? ref->element->var : "null");
    }
  }
}

void printer_print_part_enter(Printer* printer, JSState* state) {
  if(state->part_var == NULL) {
    return;
  }
  ViewNode* slot = str_map_get(state->machine->view->slots, state->node->part_name);
  js_builder_line(printer->jsb, "%s ?\?= %s();", state->part_var, state->part_make);
  js_builder_line(printer->jsb, state->part_start != NULL ? "%s.before(%s);" : "%s.before(...%s);", slot->var, state->part_var);
  print_part_refs(printer, state, true);
}

void printer_print_part_exit(Printer* printer, JSState* state) {
  if(state->part_var == NULL) {
    return;
  }
  JSBuilder* jsb = printer->jsb;
  print_part_refs(printer, state, false);
  if(state->part_start != NULL) {
    // Its nodes are the ones before the slot, back to its first: they go
    // back into its fragment, where its lists can still change them.
    ViewNode* slot = str_map_get(state->machine->view->slots, state->node->part_name);
    js_builder_open(jsb, "while(%s.previousSibling !== %s) {", slot->var, state->part_start);
    js_builder_line(jsb, "%s.prepend(%s.previousSibling);", state->part_var, slot->var);
    js_builder_close(jsb, "}");
    js_builder_line(jsb, "%s.prepend(%s);", state->part_var, state->part_start);
    return;
  }
  js_builder_open(jsb, "for(const node of %s) {", state->part_var);
  js_builder_line(jsb, "node.remove();");
  js_builder_close(jsb, "}");
}

bool printer_has_refs(const JSMachine* machine) {
  return machine != NULL && machine->view != NULL && machine->view->refs != NULL;
}

const char* printer_refs_arg(Printer* printer) {
  return printer_has_refs(printer->machine) ? printer_concat(printer, ", ", printer->refs) : "";
}
