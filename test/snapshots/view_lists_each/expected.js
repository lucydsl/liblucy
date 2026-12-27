import { diagnosticsOf } from './host.js';

// Markup, parsed once into a fragment for the machines to clone.
function template(html) {
  const element = document.createElement('template');
  element.innerHTML = html;
  return element.content;
}

let problemView;

export function createProblem({ context = {} } = {}) {
  problemView ??= template('<li><span class="where"><!></span> <!></li>');
  const dom = problemView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const li = dom.firstChild;
  const span = li.firstChild;
  const textMarker = span.nextSibling.nextSibling;
  const whereMarker = span.firstChild;
  whereMarker.replaceWith(context.where ?? '');
  textMarker.replaceWith(context.text ?? '');

  const listeners = new Set();
  const states = {
    shown: {}
  };
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  const machine = {
    state: 'shown',
    context,
    dom,
    nodes,
    send(event) {
      if(typeof event === 'string') {
        event = { type: event };
      }
      const handler = states[machine.state][event.type];
      if(handler) {
        handler(event);
        notify();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      notify();
      return machine;
    },
    stop() {
      listeners.clear();
    }
  };
  return machine;
}

let reportView;

export function createReport({ context = {} } = {}) {
  reportView ??= template('<p class="count"><!> problems</p><ol><!></ol>');
  const dom = reportView.cloneNode(true);
  const nodes = [...dom.childNodes];
  const p = dom.firstChild;
  const ol = p.nextSibling;
  const problemsMarker = p.firstChild;
  const problemsEnd = ol.firstChild;
  const problemsText = document.createTextNode(context.problems?.length ?? '');
  problemsMarker.replaceWith(problemsText);
  for(const actor of context.problems ?? []) {
    problemsEnd.before(...actor.nodes);
  }

  const listeners = new Set();
  let busy = false;
  const queue = [];
  const states = {
    ready: {
      compiled(event) {
        for(const actor of machine.context.problems ?? []) {
          actor.stop();
          for(const node of actor.nodes) {
            node.remove();
          }
        }
        machine.context = { ...machine.context, problems: [] };
        problemsText.data = machine.context.problems?.length ?? '';
        {
          const added = (diagnosticsOf(machine.context, event) ?? []).map(item => createProblem({
            context: {
              where: item.line,
              text: item.message
            }
          }).start());
          machine.context = { ...machine.context, problems: [...(machine.context.problems ?? []), ...added] };
          for(const actor of added) {
            problemsEnd.before(...actor.nodes);
          }
          problemsText.data = machine.context.problems?.length ?? '';
        }
      },
      more(event) {
        {
          const added = (event.data ?? []).map(item => createProblem({
            context: {
              where: item.line,
              text: item.message
            }
          }).start());
          machine.context = { ...machine.context, problems: [...(machine.context.problems ?? []), ...added] };
          for(const actor of added) {
            problemsEnd.before(...actor.nodes);
          }
          problemsText.data = machine.context.problems?.length ?? '';
        }
        if(machine.context.problems?.length > 5) {
          for(const actor of machine.context.problems.slice(0, -5)) {
            actor.stop();
            for(const node of actor.nodes) {
              node.remove();
            }
          }
          machine.context = { ...machine.context, problems: machine.context.problems.slice(-5) };
          problemsText.data = machine.context.problems?.length ?? '';
        }
      },
      log(event) {
        machine.context = {
          ...machine.context,
          history: [
            ...(machine.context.history ?? []),
            ...(event.data ?? []).map(item => createProblem({
              context: {
                where: 'log',
                text: item
              }
            }).start())
          ]
        };
        if(machine.context.history?.length > 2) {
          for(const actor of machine.context.history.slice(0, -2)) {
            actor.stop();
          }
          machine.context = { ...machine.context, history: machine.context.history.slice(-2) };
        }
      },
      fixed() {
        for(const actor of machine.context.problems ?? []) {
          actor.stop();
          for(const node of actor.nodes) {
            node.remove();
          }
        }
        machine.context = { ...machine.context, problems: [] };
        problemsText.data = machine.context.problems?.length ?? '';
        for(const actor of machine.context.history ?? []) {
          actor.stop();
        }
        machine.context = { ...machine.context, history: [] };
      }
    }
  };
  function enterReady() {
    machine.state = 'ready';
    {
      const added = (machine.context.diagnostics ?? []).map(item => createProblem({
        context: {
          where: item.line,
          text: item.message
        }
      }).start());
      machine.context = { ...machine.context, problems: [...(machine.context.problems ?? []), ...added] };
      for(const actor of added) {
        problemsEnd.before(...actor.nodes);
      }
      problemsText.data = machine.context.problems?.length ?? '';
    }
  }
  function notify() {
    for(const listener of listeners) {
      listener(machine);
    }
  }
  function run(step) {
    busy = true;
    try {
      step();
      notify();
      busy = false;
      if(queue.length) {
        machine.send(queue.shift());
      }
    } finally {
      queue.length = 0;
      busy = false;
    }
  }
  const machine = {
    state: 'ready',
    context,
    dom,
    nodes,
    send(event) {
      if(typeof event === 'string') {
        event = { type: event };
      }
      if(busy) {
        queue.push(event);
        return;
      }
      busy = true;
      try {
        do {
          const handler = states[machine.state][event.type];
          if(handler) {
            handler(event);
            notify();
          }
        } while((event = queue.shift()));
      } finally {
        queue.length = 0;
        busy = false;
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      run(enterReady);
      return machine;
    },
    stop() {
      for(const actor of machine.context.problems ?? []) {
        actor.stop();
      }
      for(const actor of machine.context.history ?? []) {
        actor.stop();
      }
      queue.length = 0;
      listeners.clear();
    }
  };
  return machine;
}
