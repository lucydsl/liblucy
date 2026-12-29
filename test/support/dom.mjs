// A small stand-in for the browser's DOM, for the behavioural tests of
// views on the dom target (test/behavior/ with `export const dom = true`).
// It has what the compiler's output uses (templates, cloning, walking with
// firstChild and nextSibling, before, replaceWith, replaceChildren,
// innerHTML, listeners, focus) and parses only the markup the tests and the
// compiler write: elements with quoted attributes, text, and comments.
// It is not a browser: anything about real rendering is checked in one.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

function decode(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (match, name) => {
    switch(name) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return '\'';
    }
    return String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10));
  });
}

class Node {
  constructor(document, nodeType) {
    this.ownerDocument = document;
    this.nodeType = nodeType;
    this.parentNode = null;
    this.childNodes = [];
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling() {
    const siblings = this.parentNode?.childNodes;
    return siblings ? siblings[siblings.indexOf(this) + 1] ?? null : null;
  }
  get previousSibling() {
    const siblings = this.parentNode?.childNodes;
    return siblings ? siblings[siblings.indexOf(this) - 1] ?? null : null;
  }
  get textContent() {
    return this.childNodes.map(child => child.textContent).join('');
  }
  // Strings become text nodes, and a fragment its children, as in the DOM.
  nodesOf(items) {
    const nodes = [];
    for(const item of items) {
      if(typeof item === 'string') {
        nodes.push(this.ownerDocument.createTextNode(item));
      } else if(item.nodeType === 11) {
        nodes.push(...item.childNodes);
      } else {
        nodes.push(item);
      }
    }
    return nodes;
  }
  insertAt(index, items) {
    const nodes = this.nodesOf(items);
    for(const node of nodes) {
      node.remove();
    }
    this.childNodes.splice(index, 0, ...nodes);
    for(const node of nodes) {
      node.parentNode = this;
    }
  }
  appendChild(node) {
    this.insertAt(this.childNodes.length, [node]);
    return node;
  }
  append(...items) {
    this.insertAt(this.childNodes.length, items);
  }
  prepend(...items) {
    this.insertAt(0, items);
  }
  replaceChildren(...items) {
    const nodes = this.nodesOf(items);
    for(const child of [...this.childNodes]) {
      child.remove();
    }
    this.insertAt(0, nodes);
  }
  remove() {
    if(this.parentNode) {
      const siblings = this.parentNode.childNodes;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentNode = null;
    }
  }
  before(...items) {
    const parent = this.parentNode;
    const nodes = this.nodesOf(items).filter(node => node !== this);
    for(const node of nodes) {
      node.remove();
    }
    parent.insertAt(parent.childNodes.indexOf(this), nodes);
  }
  after(...items) {
    const parent = this.parentNode;
    const nodes = this.nodesOf(items);
    for(const node of nodes) {
      node.remove();
    }
    parent.insertAt(parent.childNodes.indexOf(this) + 1, nodes);
  }
  replaceWith(...items) {
    const nodes = this.nodesOf(items);
    if(nodes.length) {
      this.before(...nodes);
    }
    this.remove();
  }
  cloneNode(deep) {
    const copy = this.shallowCopy();
    if(deep) {
      for(const child of this.childNodes) {
        copy.appendChild(child.cloneNode(true));
      }
    }
    return copy;
  }
  get innerHTML() {
    return this.childNodes.map(serialize).join('');
  }
  set innerHTML(html) {
    this.replaceChildren(...parse(this.ownerDocument, String(html)));
  }
}

class Text extends Node {
  constructor(document, data) {
    super(document, 3);
    this.data = data;
  }
  get textContent() {
    return this.data;
  }
  shallowCopy() {
    return new Text(this.ownerDocument, this.data);
  }
}

class Comment extends Node {
  constructor(document, data) {
    super(document, 8);
    this.data = data;
  }
  get textContent() {
    return '';
  }
  shallowCopy() {
    return new Comment(this.ownerDocument, this.data);
  }
}

class DocumentFragment extends Node {
  constructor(document) {
    super(document, 11);
  }
  shallowCopy() {
    return new DocumentFragment(this.ownerDocument);
  }
}

class Element extends Node {
  constructor(document, tagName) {
    super(document, 1);
    this.localName = tagName;
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    this.listeners = {};
    if(tagName === 'template') {
      this.content = new DocumentFragment(document);
    }
    // A form control's value is a property, empty to start with.
    if(tagName === 'textarea' || tagName === 'input' || tagName === 'select') {
      this.value = '';
    }
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  // Not the DOM's: fire an event at the element's listeners.
  dispatch(type, event = { type, target: this }) {
    for(const listener of this.listeners[type] ?? []) {
      listener(event);
    }
  }
  focus() {
    this.ownerDocument.activeElement = this;
  }
  get innerHTML() {
    return (this.content ?? this).childNodes.map(serialize).join('');
  }
  set innerHTML(html) {
    (this.content ?? this).replaceChildren(...parse(this.ownerDocument, String(html)));
  }
  get outerHTML() {
    return serialize(this);
  }
  shallowCopy() {
    const copy = new Element(this.ownerDocument, this.localName);
    for(const [name, value] of this.attributes) {
      copy.attributes.set(name, value);
    }
    if(this.content) {
      copy.content = this.content.cloneNode(true);
    }
    return copy;
  }
}

function serialize(node) {
  switch(node.nodeType) {
    case 3:
      return node.data.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    case 8:
      return `<!--${node.data}-->`;
    case 11:
      return node.childNodes.map(serialize).join('');
  }
  let html = `<${node.localName}`;
  for(const [name, value] of node.attributes) {
    html += value === '' ? ` ${name}` : ` ${name}="${value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  }
  html += '>';
  if(VOID.has(node.localName)) {
    return html;
  }
  return html + node.innerHTML + `</${node.localName}>`;
}

// The nodes of markup, as a list.
function parse(document, html) {
  const root = new DocumentFragment(document);
  const stack = [root];
  let i = 0;
  const top = () => stack[stack.length - 1];
  while(i < html.length) {
    if(html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      top().appendChild(new Comment(document, html.slice(i + 4, end)));
      i = end + 3;
    } else if(html.startsWith('<!', i)) {
      // A bogus comment, as the compiler's <!> is.
      const end = html.indexOf('>', i);
      top().appendChild(new Comment(document, html.slice(i + 2, end)));
      i = end + 1;
    } else if(html.startsWith('</', i)) {
      const end = html.indexOf('>', i);
      const tag = html.slice(i + 2, end).trim().toLowerCase();
      while(stack.length > 1 && stack.pop().localName !== tag) {
        // Close what it closes.
      }
      i = end + 1;
    } else if(html[i] === '<' && /[a-zA-Z]/.test(html[i + 1] ?? '')) {
      const match = /^<([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/.exec(html.slice(i));
      if(!match) {
        throw new Error(`fake DOM can't parse: ${html.slice(i, i + 40)}`);
      }
      const element = new Element(document, match[1].toLowerCase());
      for(const attr of match[2].matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
        element.attributes.set(attr[1], decode(attr[2] ?? attr[3] ?? attr[4] ?? ''));
      }
      top().appendChild(element);
      if(!VOID.has(element.localName) && !match[3]) {
        stack.push(element.content ?? element);
        // A template's content is its children: closing it pops that.
        if(element.content) {
          element.content.localName = 'template';
        }
      }
      i += match[0].length;
    } else {
      let end = html.indexOf('<', i + 1);
      if(end === -1) {
        end = html.length;
      }
      top().appendChild(new Text(document, decode(html.slice(i, end))));
      i = end;
    }
  }
  return [...root.childNodes];
}

// A document, with the parts the output uses.
export function createDocument() {
  const document = {
    activeElement: null,
    createElement: tag => new Element(document, tag.toLowerCase()),
    createTextNode: data => new Text(document, String(data)),
    createComment: data => new Comment(document, String(data)),
    createDocumentFragment: () => new DocumentFragment(document),
  };
  document.body = new Element(document, 'body');
  return document;
}

// Run fn with a document as globalThis.document, then take it away.
export async function withDocument(fn) {
  const previous = globalThis.document;
  const document = createDocument();
  globalThis.document = document;
  try {
    return await fn(document);
  } finally {
    if(previous === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = previous;
    }
  }
}
