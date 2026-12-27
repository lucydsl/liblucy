#include "internal.h"

#include <string.h>

/*
 * clear(key): the key of a list of machines (one that append adds to),
 * every machine of which is stopped and taken out.
 *
 * trim(key, count): the same list, of which only the last count machines,
 * the newest, are kept. The count is a whole number above 0, a literal:
 * a value named, not computed.
 */

static const char* const clear_help = "clear takes the key of a list, as in clear(todos).";

static const char* const trim_help =
  "trim takes the key of a list and how many of its machines to keep, the newest, as a whole number, as in trim(log, 100).";

typedef struct ClearCall {
  ClearExpression* expression;
  Keyword keyword;
} ClearCall;

static ParseStatus consume_clear_args(Parser* parser, void* expr, TokenType token, const char* arg, size_t index) {
  ClearCall* call = (ClearCall*)expr;
  ClearExpression* clear = call->expression;
  bool trim = call->keyword == KEYWORD_TRIM;
  const char* help = trim ? trim_help : clear_help;

  // index counts the commas too.
  if(index == 0 && token == TOKEN_IDENTIFIER) {
    clear->key = arg;
    clear->key_start = parser->word_start;
    return PARSE_OK;
  }
  if(trim && index == 2 && token == TOKEN_INTEGER) {
    if(!parser_number_is_valid(arg)) {
      parser_error_back(parser, parser->token_len, "A number has no leading zeros: write 7, not 07.");
      return PARSE_FATAL;
    }
    if(strcmp(arg, "0") == 0) {
      parser_error_backf(parser, parser->token_len, "trim keeps at least one machine. To keep none, clear the list: clear(%s).",
        clear->key != NULL ? clear->key : "key");
      return PARSE_FATAL;
    }
    clear->keep = arg;
    return PARSE_OK;
  }
  if(trim && index == 2 && (token == TOKEN_MEMBER_EXPRESSION || token == TOKEN_IDENTIFIER || token == TOKEN_SYMBOL)) {
    parser_error_back(parser, parser->token_len,
      "trim keeps a number of machines written in the source, as in trim(log, 100). It can't be a path or a function.");
    return PARSE_FATAL;
  }
  if(!parser_report_operator(parser, token, NULL)) {
    parser_error_back(parser, parser->token_len, help);
  }
  return PARSE_FATAL;
}

ParseStatus parser_consume_clear_call(Parser* parser, ClearExpression* expression, Keyword keyword) {
  ParseStatus status = PARSE_OK;
  bool trim = keyword == KEYWORD_TRIM;
  const char* name = trim ? "trim" : "clear";
  ClearCall call = { .expression = expression, .keyword = keyword };
  if(parse_merge(&status, parser_consume_call(parser, name, &call, &consume_clear_args)) == PARSE_FATAL) {
    return PARSE_FATAL;
  }
  if(status == PARSE_OK && (expression->key == NULL || (trim && expression->keep == NULL))) {
    parser_error_back(parser, parser->token_len, trim ? trim_help : clear_help);
    return PARSE_FATAL;
  }
  return status;
}

ParseStatus parser_consume_inline_clear(Parser* parser, Node* node, Keyword keyword) {
  ParseStatus status = PARSE_OK;

  ClearExpression* clear = expression_create_clear(parser->arena);
  if(parse_merge(&status, parser_consume_clear_call(parser, clear, keyword)) == PARSE_FATAL) {
    return PARSE_FATAL;
  }

  switch(node->type) {
    case NODE_TRANSITION: {
      TransitionAction* action = node_transition_add_action(parser->arena, (TransitionNode*)node, NULL);
      action->expression = (Expression*)clear;
      break;
    }
    case NODE_LOCAL: {
      TransitionAction* action = node_create_transition_action(parser->arena);
      action->expression = (Expression*)clear;
      node_local_add_action((LocalNode*)node, action);
      break;
    }
    default: {
      break;
    }
  }

  return status;
}
