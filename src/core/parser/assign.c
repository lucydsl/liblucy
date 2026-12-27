#include "internal.h"

#include <stdbool.h>
#include <string.h>

/*
 * each(source, spawn(x) { ... }), the value of an append: one machine for
 * each element of source, an array, which is a path or a function. In the
 * spawn's block, `item` is the element.
 */

static const char* const each_help =
  "each takes the array to make the list from, a path or a function, and a spawn, as in append(problems, each(context.diagnostics, spawn(problem) { text = item.message })).";

typedef struct EachCall {
  AssignExpression* assign;
  Expression* source;
} EachCall;

static ParseStatus consume_each_args(Parser* parser, void* expr, TokenType token, const char* arg, size_t index) {
  EachCall* call = (EachCall*)expr;
  // index counts the commas too.
  if(index == 0) {
    bool word = token == TOKEN_MEMBER_EXPRESSION || token == TOKEN_IDENTIFIER || token == TOKEN_SYMBOL;
    if(!word || (token == TOKEN_IDENTIFIER && (parser_keyword_literal(parser, arg) != NULL || strcmp(arg, "self") == 0 ||
                                              strcmp(arg, "parent") == 0 || strcmp(arg, "spawn") == 0))) {
      if(!parser_report_operator(parser, token, NULL)) {
        parser_error_back(parser, parser->token_len, each_help);
      }
      return PARSE_FATAL;
    }
    call->source = parser_consume_value(parser, token, arg);
    return call->source == NULL ? PARSE_FATAL : PARSE_OK;
  }
  if(index == 2 && token == TOKEN_IDENTIFIER && keyword_lookup(arg) == KEYWORD_SPAWN) {
    parser->in_each = true;
    ParseStatus status = parser_consume_inline_spawn(parser, call->assign);
    parser->in_each = false;
    return status;
  }
  if(!parser_report_operator(parser, token, NULL)) {
    parser_error_back(parser, parser->token_len, each_help);
  }
  return PARSE_FATAL;
}

static ParseStatus consume_each(Parser* parser, AssignExpression* assign) {
  ParseStatus status = PARSE_OK;
  if(!assign->append) {
    parser_error_back(parser, parser->token_len,
      "each makes a list of machines, so it goes in an append, as in append(problems, each(context.diagnostics, spawn(problem))). To replace a list, clear it first: clear(problems).");
    return PARSE_FATAL;
  }
  EachCall call = { .assign = assign };
  if(parse_merge(&status, parser_consume_call(parser, "each", &call, &consume_each_args)) == PARSE_FATAL) {
    return PARSE_FATAL;
  }
  if(status == PARSE_OK && (call.source == NULL || assign->value == NULL || assign->value->type != EXPRESSION_SPAWN)) {
    parser_error_back(parser, parser->token_len, each_help);
    return PARSE_FATAL;
  }
  if(assign->value != NULL && assign->value->type == EXPRESSION_SPAWN) {
    ((SpawnExpression*)assign->value)->each = call.source;
  }
  return status;
}

/* Public API */
ParseStatus parser_consume_inline_assign_args(Parser* parser, void* expr, TokenType token, const char* arg, size_t index) {
  ParseStatus status = PARSE_OK;
  AssignExpression* assign_expression = (AssignExpression*)expr;
  const char* fn_name = assign_expression->append ? "append" : "assign";

  // index counts the commas too.
  if(index == 0) {
    if(token != TOKEN_IDENTIFIER) {
      parser_error_backf(parser, parser->token_len, "%s takes the key it sets first, as in %s(name, value).", fn_name, fn_name);
      return PARSE_FATAL;
    }
    assign_expression->key = arg;
    assign_expression->key_start = parser->word_start;
  } else if(index == 2) {
    if(token == TOKEN_IDENTIFIER && strcmp(arg, "each") == 0 && parser_peek(parser) == '(') {
      if(parse_merge(&status, consume_each(parser, assign_expression)) == PARSE_FATAL) {
        return PARSE_FATAL;
      }
    } else if(token == TOKEN_IDENTIFIER && keyword_lookup(arg) == KEYWORD_SPAWN) {
      if(parse_merge(&status, parser_consume_inline_spawn(parser, assign_expression)) == PARSE_FATAL) {
        return PARSE_FATAL;
      }
    } else {
      // A value: assign(done, true), assign(name, event.data.name),
      // assign(total, :sum).
      assign_expression->value = parser_consume_value(parser, token, arg);
      if(assign_expression->value == NULL) {
        return PARSE_FATAL;
      }
    }
  } else {
    if(!parser_report_operator(parser, token, NULL)) {
      parser_error_backf(parser, parser->token_len, "%s takes a key and a value, as in %s(name, value).", fn_name, fn_name);
    }
    return PARSE_FATAL;
  }

  return status;
}

ParseStatus parser_consume_append_call(Parser* parser, AssignExpression* expression) {
  ParseStatus status = PARSE_OK;
  expression->append = true;
  if(parse_merge(&status, parser_consume_call(parser, "append", expression, &parser_consume_inline_assign_args)) == PARSE_FATAL) {
    return PARSE_FATAL;
  }
  // Only a spawn can be appended.
  if(status == PARSE_OK && (expression->key == NULL || expression->value == NULL || expression->value->type != EXPRESSION_SPAWN)) {
    parser_error_back(parser, parser->token_len,
      "append takes the key of a list and a spawn, as in append(todos, spawn(todoItem)), or an each, as in append(todos, each(context.titles, spawn(todoItem))).");
    return PARSE_FATAL;
  }
  return status;
}

static ParseStatus consume_inline(Parser* parser, Node* node, bool append) {
  ParseStatus status = PARSE_OK;
  AssignExpression* assign_expression = expression_create_assign(parser->arena);

  ParseStatus call = append ? parser_consume_append_call(parser, assign_expression) : parser_consume_call(parser, "assign", assign_expression, &parser_consume_inline_assign_args);
  if(parse_merge(&status, call) == PARSE_FATAL) {
    return PARSE_FATAL;
  }

  switch(node->type) {
    case NODE_TRANSITION: {
      TransitionNode* transition_node = (TransitionNode*)node;
      TransitionAction* action = node_transition_add_action(parser->arena, transition_node, NULL);
      action->expression = (Expression*)assign_expression;
      break;
    }
    case NODE_LOCAL: {
      LocalNode* local_node = (LocalNode*)node;
      TransitionAction* action = node_create_transition_action(parser->arena);
      action->expression = (Expression*)assign_expression;
      node_local_add_action(local_node, action);
      break;
    }
    default: {
      break;
    }
  }

  return status;
}

ParseStatus parser_consume_inline_assign(Parser* parser, Node* node) {
  return consume_inline(parser, node, false);
}

ParseStatus parser_consume_inline_append(Parser* parser, Node* node) {
  return consume_inline(parser, node, true);
}
