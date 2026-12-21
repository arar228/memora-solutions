import { parse } from 'parse5';

// Keep this independent of the server's CSP generator. Use HTML tokenization
// and newline handling for the code the browser actually sees.
export function documentScripts(html) {
  const scripts = [];
  function visit(node) {
    if (node.tagName === 'script') {
      scripts.push({
        attributes: Object.fromEntries(node.attrs.map(({ name, value }) => [name, value])),
        source: node.childNodes.map(child => child.value).join(''),
      });
    } else {
      for (const child of node.childNodes ?? []) visit(child);
    }
  }
  visit(parse(html));
  return scripts;
}
