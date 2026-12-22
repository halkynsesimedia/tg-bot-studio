export async function webpPreview(file: Blob, side: number) {
  const img = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas'),
      scale = Math.min(1, side / Math.max(img.width, img.height));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Could not process the image');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', side <= 192 ? 0.9 : 0.78);
  } finally {
    img.close();
  }
}
