// A machine kept in a key, with hydration. The server's render() writes
// the kept machine's render() in place, between markers; the browser's
// machine takes over the server's nodes, and shows its own kept machine
// where the server's was, as for a list's machines. That one's events go
// to it, and assigning another machine replaces it there.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withDocument } from '../support/dom.mjs';

export const hydrate = true;

export const source = `
machine runner {
  input label

  initial state running {
    finish => finished
  }

  state finished {}

  view {
    <p class="runner">{label} <button on:click={finish}>Finish</button></p>
  }
}

machine console {
  initial state idle {
    @entry => assign(link, spawn(runner) { label = 'first' })
    run => assign(link, spawn(runner) { label = event.data })
    exit => stop(link)
  }

  view {
    <section><h2>Console</h2>{link}<footer>end</footer></section>
  }
}
`;

export default async function run({ mod, assert }) {
  // The server's side, compiled here as the test compiles the browser's.
  const work = mkdtempSync(join(tmpdir(), 'lucy-behavior-ssr-'));
  let html;
  try {
    writeFileSync(join(work, 'machine.lucy'), source);
    execFileSync(process.env.LUCYC || 'bin/lucyc', ['--target', 'ssr', '--hydrate', '--out-file', join(work, 'server.js'), join(work, 'machine.lucy')]);
    const server = await import(pathToFileURL(join(work, 'server.js')));
    html = server.createConsole().start().render();
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  assert.equal(html,
    '<section><h2>Console</h2><!--[--><p class="runner"><!--[-->first<!--]--> <button>Finish</button></p><!--]-->' +
    '<footer>end</footer></section>');

  await withDocument(document => {
    const root = document.createElement('div');
    root.innerHTML = html;
    const section = root.firstChild;
    const [h2, start] = section.childNodes;
    const footer = section.lastChild;
    const serverRunner = start.nextSibling;
    const console = mod.createConsole({ hydrate: root }).start();

    // The server's nodes are the console's, and the kept machine is in the
    // server's place, between the markers, in place of what it rendered.
    assert.equal(console.nodes[0], section);
    assert.equal(section.firstChild, h2);
    assert.equal(section.lastChild, footer);
    assert.equal(serverRunner.parentNode, null);
    const first = console.context.link;
    assert.equal(start.nextSibling, first.nodes[0]);
    assert.equal(section.innerHTML,
      '<h2>Console</h2><!--[--><p class="runner">first <button>Finish</button></p><!--]--><footer>end</footer>');

    // Its events go to it.
    first.nodes[0].childNodes.find(node => node.localName === 'button').dispatch('click');
    assert.equal(first.state, 'finished');

    // Another one replaces it, in the same place; stop takes it out.
    console.send({ type: 'run', data: 'second' });
    assert.equal(first.nodes[0].parentNode, null);
    assert.equal(section.innerHTML,
      '<h2>Console</h2><!--[--><p class="runner">second <button>Finish</button></p><!--]--><footer>end</footer>');
    console.send('exit');
    assert.equal(section.innerHTML, '<h2>Console</h2><!--[--><!--]--><footer>end</footer>');
  });
}
