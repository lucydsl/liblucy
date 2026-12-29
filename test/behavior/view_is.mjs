// is(state) and is(key, state) on the dom target (decision lucydsl/home
// 024e12b). A binding with is is set again when the state changes: the
// machine's own, right after it does, and a kept machine's, when it does,
// when another machine is kept in the key, and before the parent handles
// its next event. That last is the website's tab case: a tab bar kept in a
// key sends its parent an event right after changing tab, and the parent's
// action, reading the DOM, finds the panel already shown. aria- and data-
// attributes write true and false as words.
import { withDocument } from '../support/dom.mjs';

export const modules = {
  './host.js': `
import { log } from './log.js';
export function placeCaret(context, event, refs) {
  log.push(['caret', refs.js.hasAttribute('hidden'), refs.js.getAttribute('aria-hidden')]);
}
`,
};

export const source = `
use './host.js' { placeCaret }

machine tabs {
  initial state lucy {
    pick => js
  }
  state js {
    @entry => send(parent, showJs)
    pick => lucy
    nest => more.deep
  }
  state more {
    pick => lucy
    machine inner {
      initial state shallow {}
      state deep {}
    }
  }

  view {
    <button aria-selected={is(lucy)} on:click={pick}>Lucy</button>
    <button aria-selected={is(js)}>JS</button>
    <button aria-selected={is(more)} data-deep={is(more.deep)}>More</button>
  }
}

machine page {
  initial state idle {
    @entry => assign(sourceTabs, spawn(tabs))
    showJs => action(placeCaret)
    swap => assign(sourceTabs, spawn(tabs))
    drop => stop(sourceTabs)
    forget => assign(sourceTabs, null)
    go => guard(is(sourceTabs, more)) => busy
    busy => busy
  }
  state busy {
    back => guard(!is(sourceTabs, more.deep)) => idle
    view(status) {
      <p class="status" hidden={!is(busy)} data-tab={is(sourceTabs, lucy)}>{is(sourceTabs, more)}</p>
    }
  }

  view {
    {sourceTabs}
    <pre hidden={!is(sourceTabs, lucy)}>lucy</pre>
    <pre ref:js hidden={!is(sourceTabs, js)} aria-hidden={!is(sourceTabs, js)}>js</pre>
    <pre hidden={!is(sourceTabs, more)}>more</pre>
    <span class="mode">{is(idle)} {!is(busy)}</span>
    <div>{part(status)}</div>
  }
}
`;

export default function run({ mod, assert, log }) {
  return withDocument(document => {
    const page = mod.createPage().start();
    document.body.append(page.dom);
    // The tab bar's buttons come first, shown where {sourceTabs} is.
    const [lucyPanel, jsPanel, morePanel, mode, div] = page.nodes.filter(node => node.nodeType === 1 && node.localName !== 'button');
    const tabs = () => page.context.sourceTabs;
    const buttons = () => tabs().nodes.filter(node => node.nodeType === 1);

    // The tab bar's own state, as the machine starts: aria-selected is a word.
    assert.equal(tabs().state, 'lucy');
    assert.deepEqual(buttons().map(button => button.getAttribute('aria-selected')), ['true', 'false', 'false']);
    assert.equal(buttons()[2].getAttribute('data-deep'), 'false');

    // The parent's, from the kept machine's.
    assert.equal(lucyPanel.hasAttribute('hidden'), false);
    assert.equal(jsPanel.hasAttribute('hidden'), true);
    assert.equal(jsPanel.getAttribute('aria-hidden'), 'true');
    assert.equal(mode.textContent, 'true true');

    // The tab changes in the tab bar, whose state's @entry sends showJs: the
    // parent's view is current by the time placeCaret reads it.
    buttons()[0].dispatch('click');
    assert.equal(tabs().state, 'js');
    assert.deepEqual(buttons().map(button => button.getAttribute('aria-selected')), ['false', 'true', 'false']);
    assert.deepEqual(log, [['caret', false, 'false']]);
    assert.equal(lucyPanel.hasAttribute('hidden'), true);
    assert.equal(jsPanel.hasAttribute('hidden'), false);

    // A nested state: is of its parent state is true in any of its children.
    tabs().send('nest');
    assert.equal(tabs().state, 'more.deep');
    assert.deepEqual(buttons().map(button => button.getAttribute('aria-selected')), ['false', 'false', 'true']);
    assert.equal(buttons()[2].getAttribute('data-deep'), 'true');
    assert.equal(jsPanel.hasAttribute('hidden'), true);
    assert.equal(morePanel.hasAttribute('hidden'), false);

    // A guard reads the kept machine's state, and the machine's own state
    // shows as it changes.
    page.send('go');
    assert.equal(page.state, 'busy');
    assert.equal(mode.textContent, 'false false');

    // The part, made now, shows the states as they are.
    const status = div.childNodes.find(node => node.nodeType === 1);
    assert.equal(status.hasAttribute('hidden'), false);
    assert.equal(status.getAttribute('data-tab'), 'false');
    assert.equal(status.textContent, 'true');

    // A negated guard: still in more.deep, so not back.
    page.send('back');
    assert.equal(page.state, 'busy');

    // The tab bar changes with no event to the parent: its subscription
    // sets the parent's view, the part's too.
    tabs().send('pick');
    assert.equal(tabs().state, 'lucy');
    assert.equal(lucyPanel.hasAttribute('hidden'), false);
    assert.equal(morePanel.hasAttribute('hidden'), true);
    assert.equal(status.getAttribute('data-tab'), 'true');
    assert.equal(status.textContent, 'false');
    page.send('back');
    assert.equal(page.state, 'idle');
    assert.equal(mode.textContent, 'true true');

    // Another machine in the key: the view follows it, and not the old one.
    const old = tabs();
    tabs().send('pick');
    assert.equal(jsPanel.hasAttribute('hidden'), false);
    page.send('swap');
    assert.notEqual(tabs(), old);
    assert.equal(tabs().state, 'lucy');
    assert.equal(jsPanel.hasAttribute('hidden'), true);
    old.send('pick');
    assert.equal(jsPanel.hasAttribute('hidden'), true);
    buttons()[0].dispatch('click');
    assert.equal(jsPanel.hasAttribute('hidden'), false);
    assert.equal(log.length, 3);

    // stop(key), and a key assigned nothing: is is false.
    page.send('drop');
    assert.equal(page.context.sourceTabs, null);
    assert.equal(lucyPanel.hasAttribute('hidden'), true);
    assert.equal(jsPanel.hasAttribute('hidden'), true);
    assert.equal(jsPanel.getAttribute('aria-hidden'), 'true');
    page.send('swap');
    assert.equal(lucyPanel.hasAttribute('hidden'), false);
    page.send('forget');
    assert.equal(lucyPanel.hasAttribute('hidden'), true);
    page.send('go');
    assert.equal(page.state, 'idle');
  });
}
