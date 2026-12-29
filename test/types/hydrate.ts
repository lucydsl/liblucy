// Checked against side.lucy built with --hydrate, for either target: the
// declarations are the same. A line with @ts-expect-error must not
// type-check.
import {
  createCell, createClock, createCounter, createItem,
  type CellMachine, type CellServerMachine, type CreateCellOptions,
} from './side.js';

declare const root: ParentNode;
const context = { title: 'Notes', output: 'none', items: [] as unknown[] };
const compute = () => 'done';

// The server: no hydrate, and render(), with no casts.
const html: string = createCell<'ssr'>({ context, assigns: { compute } }).start().render();
const server: CellServerMachine = createCell<'ssr'>({ context: { title: 'Notes' }, assigns: { compute } });
const clockHtml: string = createClock<'ssr'>().start().render();
const ssrOptions: CreateCellOptions<'ssr'> = { context: { title: 'Notes' }, assigns: { compute } };
// @ts-expect-error: the server's machine is given no hydrate
createCell<'ssr'>({ context, assigns: { compute }, hydrate: root });
// @ts-expect-error: and has no nodes
createCell<'ssr'>({ context, assigns: { compute } }).nodes;

// The browser, the default side: hydrate, and the machine's nodes.
const cell = createCell({ context, assigns: { compute }, hydrate: root });
const nodes: ChildNode[] = cell.start().nodes;
const title: string = cell.context.title;
const browser: CellMachine<typeof context> = cell;
const dom: CellMachine = createCell<'dom'>({ context, assigns: { compute }, hydrate: root });
const clockNodes: ChildNode[] = createClock({ hydrate: root }).nodes;
// @ts-expect-error: the browser's machine needs hydrate
createCell({ context, assigns: { compute } });
// @ts-expect-error: even when it needs nothing else
createClock();
// @ts-expect-error: and has no render()
cell.render();
// @ts-expect-error: nor dom, as it adopts the server's nodes
cell.dom;

// The context's type, given after the side.
interface Context { title: string; output: string; items: unknown[]; extra: number }
const typed = createCell<'dom', Context>({
  context: { title: 'Notes' },
  assigns: { compute: context => String(context.extra) },
  hydrate: root,
});
const extra: number = typed.context.extra;
const typedServer: string = createCell<'ssr', Context>({ context: { title: 'Notes' }, assigns: { compute } }).render();
// @ts-expect-error: the context first, as before the side, no longer fits
createCell<Context>({ context, assigns: { compute }, hydrate: root });

// A machine a parent spawns isn't hydrated itself, on either side.
const item: DocumentFragment = createItem({ context: { label: 'One' } }).dom;
const itemHtml: string = createItem<'ssr'>({ context: { label: 'One' } }).render();

// A machine with no view is the same on both sides.
const count: number = createCounter<'ssr', { count: number }>({ assigns: { next: context => context.count + 1 } }).context.count;
const counter = createCounter({ assigns: { next: () => 1 } });
counter.send('tick');

export { html, server, clockHtml, ssrOptions, nodes, title, browser, dom, clockNodes, extra, typedServer, item, itemHtml, count };
