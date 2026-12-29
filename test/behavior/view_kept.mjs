// {key} on the dom target, where assign(key, spawn(...)) keeps a machine in
// the key, shows that machine's view in its place (home#26). Assigning
// another machine shows its view where the old one was, stop(key) takes
// it out, and a key holding nothing shows nothing. The child's own DOM
// events go to the child. A part can show one too.
import { withDocument } from '../support/dom.mjs';

// An element's markup without the empty comments that mark places.
const html = element => element.innerHTML.replace(/<!---->/g, '');
// The Finish button of a runner's view.
const buttonOf = runner => runner.nodes[0].childNodes.find(node => node.localName === 'button');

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
    run => assign(link, spawn(runner) { label = event.data }) => running
  }

  state running {
    run => assign(link, spawn(runner) { label = event.data })
    exit => stop(link) => idle
    forget => assign(link, null) => idle
    open => open
    show => assign(panel, spawn(runner) { label = event.data })
  }

  state open {
    show => assign(panel, spawn(runner) { label = event.data })
    close => running
    hide => stop(panel)

    view(drawer) {
      {panel}
      <hr>
    }
  }

  view {
    <section>
      <h2>Console</h2>
      {link}
      <footer>end</footer>
    </section>
    <div>{part(drawer)}</div>
  }
}
`;

export default function run({ mod, assert }) {
  return withDocument(document => {
    const console = mod.createConsole().start();
    document.body.append(console.dom);
    const [section, div] = console.nodes;

    // Nothing in the key, so nothing shown.
    assert.equal(html(section), '<h2>Console</h2><footer>end</footer>');

    // The kept machine's view, in its place.
    console.send({ type: 'run', data: 'one' });
    const first = console.context.link;
    assert.equal(html(section), '<h2>Console</h2><p class="runner">one <button>Finish</button></p><footer>end</footer>');
    assert.equal(section.childNodes[1], first.nodes[0]);
    // It goes before the marker of its place.
    assert.equal(section.innerHTML, '<h2>Console</h2><p class="runner">one <button>Finish</button></p><!----><footer>end</footer>');

    // Its own events go to it, and not to the console.
    buttonOf(first).dispatch('click');
    assert.equal(first.state, 'finished');
    assert.equal(console.state, 'running');

    // Another machine in the key shows in the old one's place.
    console.send({ type: 'run', data: 'two' });
    const second = console.context.link;
    assert.notEqual(second, first);
    assert.equal(first.nodes[0].parentNode, null);
    assert.equal(html(section), '<h2>Console</h2><p class="runner">two <button>Finish</button></p><footer>end</footer>');
    assert.equal(section.childNodes[1], second.nodes[0]);

    // stop(key) takes it out.
    console.send('exit');
    assert.equal(console.context.link, null);
    assert.equal(second.nodes[0].parentNode, null);
    assert.equal(html(section), '<h2>Console</h2><footer>end</footer>');

    // So does a key assigned nothing.
    console.send({ type: 'run', data: 'three' });
    assert.equal(html(section), '<h2>Console</h2><p class="runner">three <button>Finish</button></p><footer>end</footer>');
    console.send('forget');
    assert.equal(html(section), '<h2>Console</h2><footer>end</footer>');

    // A part shows one too, put in when the part is made, and the part
    // keeps it while its state isn't active.
    console.send({ type: 'run', data: 'four' });
    console.send('open');
    assert.equal(html(div), '<hr>');
    console.send({ type: 'show', data: 'panel one' });
    assert.equal(html(div), '<p class="runner">panel one <button>Finish</button></p><hr>');
    console.send({ type: 'show', data: 'panel two' });
    assert.equal(html(div), '<p class="runner">panel two <button>Finish</button></p><hr>');
    buttonOf(console.context.panel).dispatch('click');
    assert.equal(console.context.panel.state, 'finished');
    assert.equal(console.state, 'open');
    console.send('close');
    assert.equal(html(div), '');
    console.send({ type: 'show', data: 'panel three' });
    assert.equal(html(div), '');
    console.send('open');
    assert.equal(html(div), '<p class="runner">panel three <button>Finish</button></p><hr>');
    console.send('hide');
    assert.equal(html(div), '<hr>');
    assert.equal(console.nodes.length, 2);
  });
}
