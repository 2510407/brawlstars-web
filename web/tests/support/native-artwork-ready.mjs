export async function waitForNativeArtwork(page) {
  return page.evaluate(async () => {
    const paths = new Set([...document.querySelectorAll('svg image')].map(node => node.getAttribute('href')).filter(Boolean));
    for (const node of document.images) if (node.currentSrc || node.src) paths.add(node.currentSrc || node.src);
    await Promise.all([...paths].map(async path => { const image = new Image(); image.src = path; await image.decode(); }));
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { decodedImages: paths.size };
  });
}
