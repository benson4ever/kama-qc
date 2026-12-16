// Compress an image File/Blob client-side using a canvas. Caps the largest
// dimension and re-encodes as JPEG to keep factory-connection uploads small.
// 3500/0.85 was chosen by side-by-side tests on real QC photos (Dec 2026): it keeps
// label print and stitching clear at ~3 MB, about half the upload time of originals.
// Throws when the phone cannot read the file; the caller tells the user.
export async function compressImage(file, { maxDim = 3500, quality = 0.85 } = {}) {
  const src = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    const img = await loadImage(src);
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) throw new Error('Could not process photo');
    return blob;
  } finally {
    URL.revokeObjectURL(src);
    canvas.width = 0; canvas.height = 0; // gives the memory back at once on iOS
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read photo'));
    img.src = src;
  });
}
