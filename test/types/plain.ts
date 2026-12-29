// Checked against side.lucy built without hydration, for either target:
// the declarations are the same. A line with @ts-expect-error must not
// type-check.
import { createCell, createClock, createItem, type CellMachine, type CellServerMachine } from './side.js';

declare const root: ParentNode;
const context = { title: 'Notes', output: 'none', items: [] as unknown[] };
const compute = () => 'done';

// The server: render(), with no casts.
const html: string = createCell<'ssr'>({ context, assigns: { compute } }).start().render();
const server: CellServerMachine = createCell<'ssr'>({ context: { title: 'Notes' }, assigns: { compute } });
const clockHtml: string = createClock<'ssr'>().start().render();
// @ts-expect-error: no hydrate without hydration
createCell<'ssr'>({ context, assigns: { compute }, hydrate: root });
// @ts-expect-error: the server's machine has no dom
createCell<'ssr'>({ context, assigns: { compute } }).dom;

// The browser, the default side: the view, to attach, and its nodes.
const cell = createCell({ context, assigns: { compute } });
const fragment: DocumentFragment = cell.start().dom;
const nodes: ChildNode[] = cell.nodes;
const browser: CellMachine<typeof context> = cell;
const clock: DocumentFragment = createClock().dom;
// @ts-expect-error: no hydrate without hydration
createCell({ context, assigns: { compute }, hydrate: root });
// @ts-expect-error: the browser's machine has no render()
cell.render();

// The context's type, given after the side.
interface Context { title: string; output: string; items: unknown[]; extra: number }
const typed = createCell<'dom', Context>({ context: { title: 'Notes' }, assigns: { compute: context => String(context.extra) } });
const extra: number = typed.context.extra;

const itemHtml: string = createItem<'ssr'>({ context: { label: 'One' } }).render();

export { html, server, clockHtml, fragment, nodes, browser, clock, extra, itemHtml };
