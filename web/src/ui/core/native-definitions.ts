import { nativeNineSliceMarkup, type NativeSliceAxis } from './native-nine-slice';

let nextPool = 0;

export class NativeDefinitionPool {
  readonly prefix = `native-shared-${nextPool++}-`;
  private readonly definitions = new Map<string, string>();
  private pending: string[] = [];
  private readonly definitionIds = new Set<string>();
  private disposed = false;

  get size() { return this.definitions.size; }

  defineLeaf(tag: 'g' | 'filter', attributes: string, body: string): string | null {
    if (this.disposed) throw new Error('Native definition pool is disposed');
    const markup = attributes + ' ' + body;
    if (/\bid\s*=|\b(?:tabindex|role|data-action|data-native-(?:motion|loop))\s*=|\bon\w+\s*=/i.test(markup)
      || /<(?:animate\w*|set|mpath|script|style|foreignObject)\b/i.test(body)
      || /\b(?:href|xlink:href)\s*=\s*["']\s*#|url\(\s*["']?\s*#/i.test(markup)
      || tag === 'g' && /<g\b/i.test(body)) return null;
    const key = `${tag}\n${attributes}\n${body}`;
    const existing = this.definitions.get(key);
    if (existing) return existing;
    const id = `${this.prefix}${this.definitions.size}`;
    this.definitions.set(key, id);
    this.definitionIds.add(id);
    this.pending.push(`<${tag} id="${id}"${attributes ? ' ' + attributes : ''}>${body}</${tag}>`);
    return id;
  }

  takePending(): string {
    if (this.disposed) throw new Error('Native definition pool is disposed');
    const markup = this.pending.join('');
    this.pending = [];
    return markup;
  }

  defineSlice(content: string, x: NativeSliceAxis, y: NativeSliceAxis): string | null {
    if (this.disposed) throw new Error('Native definition pool is disposed');
    if (/\bid\s*=|\b(?:tabindex|role|data-action|data-native-(?:motion|loop)(?:-[\w-]+)?)\s*=|\bon\w+\s*=/i.test(content)
      || /<(?:animate\w*|set|mpath|script|style|foreignObject)\b/i.test(content)) return null;
    const references = /(?:\b(?:href|xlink:href)\s*=\s*["']\s*#|url\(\s*["']?\s*#)([^"'\s)]+)/gi;
    for (const ref of content.matchAll(references)) if (!this.definitionIds.has(ref[1])) return null;
    const coordinates = [...x.source, ...x.dest, ...y.source, ...y.dest];
    if (x.source.length !== 4 || x.dest.length !== 4 || y.source.length !== 4 || y.dest.length !== 4 || !coordinates.every(Number.isFinite)) return null;
    const key = `slice\n${coordinates.join(',')}\n${content}`;
    let id = this.definitions.get(key);
    const fresh = id === undefined;
    if (!id) {
      id = `${this.prefix}${this.definitions.size}`;
      this.definitions.set(key, id);
    }
    const markup = nativeNineSliceMarkup(id, content, x, y, fresh);
    if (fresh) {
      for (const ownedId of markup.definitionIds) this.definitionIds.add(ownedId);
      this.pending.push(markup.definitions.join(''));
    }
    return markup.paint;
  }

  dispose() {
    this.disposed = true;
    this.pending = [];
    this.definitions.clear();
    this.definitionIds.clear();
  }
}

export function nativeDefinitionStore(pool: NativeDefinitionPool) {
  return `<svg xmlns="http://www.w3.org/2000/svg" data-native-definition-pool="${pool.prefix}" width="0" height="0" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden;pointer-events:none"><defs>${pool.takePending()}</defs></svg>`;
}
