#include "internal.h"

#include <stddef.h>
#include <string.h>

static const struct {
  const char* name;
  Keyword key;
} keywords[] = {
  { "use", KEYWORD_USE },
  { "state", KEYWORD_STATE },
  { "initial", KEYWORD_INITIAL },
  { "final", KEYWORD_FINAL },
  { "action", KEYWORD_ACTION },
  { "guard", KEYWORD_GUARD },
  { "assign", KEYWORD_ASSIGN },
  { "invoke", KEYWORD_INVOKE },
  { "machine", KEYWORD_MACHINE },
  { "delay", KEYWORD_DELAY },
  { "on", KEYWORD_ON },
  { "spawn", KEYWORD_SPAWN },
  { "send", KEYWORD_SEND },
  { "event", KEYWORD_EVENT },
  { "input", KEYWORD_INPUT },
  { "append", KEYWORD_APPEND },
  { "remove", KEYWORD_REMOVE },
  { "clear", KEYWORD_CLEAR },
  { "trim", KEYWORD_TRIM },
  { "stop", KEYWORD_STOP },
  { "view", KEYWORD_VIEW },
};

Keyword keyword_lookup(const char* key) {
  if(key == NULL) {
    return KEYWORD_NONE;
  }
  for(size_t i = 0; i < sizeof(keywords) / sizeof(keywords[0]); i++) {
    if(strcmp(keywords[i].name, key) == 0) {
      return keywords[i].key;
    }
  }
  return KEYWORD_NONE;
}

Keyword parser_action_keyword(const Parser* parser, const char* word) {
  Keyword key = keyword_lookup(word);
  if(key != KEYWORD_STOP) {
    return key;
  }
  // stop is the action only when it is called, so that a state can still
  // be called stop and be a target.
  size_t i = parser->index + 1;
  while(i < parser->source_len && (parser->source[i] == ' ' || parser->source[i] == '\t')) {
    i++;
  }
  return i < parser->source_len && parser->source[i] == '(' ? KEYWORD_STOP : KEYWORD_NONE;
}

LocalKind local_lookup(const char* key) {
  if(key == NULL) {
    return LOCAL_NONE;
  }
  if(strcmp(key, "@entry") == 0) {
    return LOCAL_ENTRY;
  }
  if(strcmp(key, "@exit") == 0) {
    return LOCAL_EXIT;
  }
  return LOCAL_NONE;
}

const char* local_name(LocalKind key) {
  if(key == LOCAL_ENTRY) {
    return "@entry";
  } else if(key == LOCAL_EXIT) {
    return "@exit";
  }
  // Should never happen.
  return NULL;
}
