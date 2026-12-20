// ot-builder rebuilds features during GC and merging, losing their UI name references.
export function saveFeatureParams(font) {
  const params = new Map();
  for (const f of font.gsub.features) {
    if (f.params) params.set(f.tag, f.params);
  }
  return () => {
    for (const f of font.gsub.features) {
      if (params.has(f.tag)) f.params = params.get(f.tag);
    }
  };
}
