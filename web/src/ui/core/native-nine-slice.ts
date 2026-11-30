export interface NativeSliceAxis {
  source: readonly number[];
  dest: readonly number[];
}

export function nativeNineSliceMarkup(id: string, content: string, x: NativeSliceAxis, y: NativeSliceAxis, includeDefinitions = true) {
  const definitions = includeDefinitions ? [`<g id="${id}">${content}</g>`] : [];
  let paint = '';
  const definitionIds = includeDefinitions ? [id] : [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
    const sw = x.source[col + 1] - x.source[col], sh = y.source[row + 1] - y.source[row];
    const dw = x.dest[col + 1] - x.dest[col], dh = y.dest[row + 1] - y.dest[row];
    if (!(sw > 0 && sh > 0 && dw > 0 && dh > 0)) continue;
    const patch = `${id}-${row}-${col}`, ax = dw / sw, ay = dh / sh;
    const padding = 2;
    if (includeDefinitions) {
      definitionIds.push(patch);
      definitions.push(`<pattern id="${patch}" patternUnits="userSpaceOnUse" x="${x.dest[col] - padding}" y="${y.dest[row] - padding}" width="${dw + padding * 2}" height="${dh + padding * 2}" viewBox="${x.source[col] - padding / ax} ${y.source[row] - padding / ay} ${sw + padding * 2 / ax} ${sh + padding * 2 / ay}" preserveAspectRatio="none"><use href="#${id}"/></pattern>`);
    }
    paint += `<rect x="${x.dest[col]}" y="${y.dest[row]}" width="${dw}" height="${dh}" fill="url(#${patch})" shape-rendering="crispEdges"/>`;
  }
  return { definitions, paint, definitionIds };
}
