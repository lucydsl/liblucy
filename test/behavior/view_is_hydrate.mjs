// is(state) and is(key, state) on the server and with hydration. render()
// reads the machine's state and the kept machine's as it renders, aria-
// and data- attributes writing true and false as words; the browser's
// machine takes over the server's nodes with the same states, so nothing
// changes as it starts, and then its bindings follow the states.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withDocument } from '../support/dom.mjs';

export const hydrate = true;

export const source = `
machine tabs {
  initial state lucy {
    pick => js
  }
  state js {
    pick => lucy
  }

  view {
    <button aria-selected={is(lucy)} on:click={pick}>Lucy</button><button aria-selected={is(js)}>JS</button>
  }
}

machine page {
  initial state idle {
    @entry => assign(sourceTabs, spawn(tabs))
    go => busy
    drop => stop(sourceTabs)
  }
  state busy {
    back => idle
    view(status) {
      <em data-js={is(sourceTabs, js)}>{is(busy)}</em>
    }
  }

  view {
    <nav>{sourceTabs}</nav><pre hidden={!is(sourceTabs, lucy)} data-open={true} data-shut={false}>lucy</pre><pre hidden={!is(sourceTabs, js)}>js</pre><p data-idle={is(idle)}>{!is(busy)}</p><div>{part(status)}</div>
  }
}
`;

export default async function run({ mod, assert }) {
  // The server's side, compiled here as the test compiles the browser's.
  const work = mkdtempSync(join(tmpdir(), 'lucy-behavior-ssr-'));
  let server;
  try {
    writeFileSync(join(work, 'machine.lucy'), source);
    execFileSync(process.env.LUCYC || 'bin/lucyc', ['--target', 'ssr', '--hydrate', '--out-file', join(work, 'server.js'), join(work, 'machine.lucy')]);
    server = await import(pathToFileURL(join(work, 'server.js')));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const serverPage = server.createPage().start();
  const html = serverPage.render();
  assert.equal(html,
    '<nav><!--[--><button aria-selected="true">Lucy</button><button aria-selected="false">JS</button><!--]--></nav>' +
    '<pre data-open="true" data-shut="false">lucy</pre><pre hidden>js</pre>' +
    '<p data-idle="true"><!--[-->true<!--]--></p><div><!--[--><!--]--></div>');

  // On the server too, render() reads the states as they are now.
  serverPage.context.sourceTabs.send('pick');
  serverPage.send('go');
  assert.equal(serverPage.render(),
    '<nav><!--[--><button aria-selected="false">Lucy</button><button aria-selected="true">JS</button><!--]--></nav>' +
    '<pre hidden data-open="true" data-shut="false">lucy</pre><pre>js</pre>' +
    '<p data-idle="false"><!--[-->false<!--]--></p><div><!--[--><em data-js="true"><!--[-->true<!--]--></em><!--]--></div>');
  serverPage.send('back');
  serverPage.send('drop');
  assert.match(serverPage.render(), /<pre hidden data-open="true" data-shut="false">lucy<\/pre><pre hidden>js<\/pre>/);

  await withDocument(document => {
    const root = document.createElement('div');
    root.innerHTML = html;
    const [nav, lucyPanel, jsPanel, p, div] = root.childNodes;
    const page = mod.createPage({ hydrate: root }).start();

    // Taken over as the server rendered it: the same attributes and text,
    // the kept machine's buttons made again in the server's place.
    assert.equal(page.nodes[0], nav);
    const strip = element => element.innerHTML.replace(/<!--\[-->|<!--\]-->/g, '');
    assert.equal(root.innerHTML.replace(/<!---->/g, ''), html);
    assert.equal(strip(nav), '<button aria-selected="true">Lucy</button><button aria-selected="false">JS</button>');
    assert.equal(lucyPanel.hasAttribute('hidden'), false);
    assert.equal(jsPanel.hasAttribute('hidden'), true);
    assert.equal(p.getAttribute('data-idle'), 'true');
    assert.equal(p.textContent, 'true');

    // Then the bindings follow the states.
    const tabs = page.context.sourceTabs;
    tabs.nodes[0].dispatch('click');
    assert.equal(tabs.state, 'js');
    assert.equal(strip(nav), '<button aria-selected="false">Lucy</button><button aria-selected="true">JS</button>');
    assert.equal(lucyPanel.hasAttribute('hidden'), true);
    assert.equal(jsPanel.hasAttribute('hidden'), false);
    page.send('go');
    assert.equal(p.getAttribute('data-idle'), 'false');
    assert.equal(p.textContent, 'false');
    assert.equal(strip(div), '<em data-js="true">true</em>');
    tabs.send('pick');
    assert.equal(strip(div), '<em data-js="false">true</em>');
    page.send('back');
    page.send('drop');
    assert.equal(lucyPanel.hasAttribute('hidden'), true);
    assert.equal(jsPanel.hasAttribute('hidden'), true);
  });
}
