const DEFAULT_MAX_DIMENSION = 1800;
const DEFAULT_QUALITY = 0.82;

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeWithImageElement(file: Blob): Promise<DecodedImage> {
  if (
    typeof Image === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    throw new Error("Image decoding is not supported in this environment.");
  }

  const objectUrl = URL.createObjectURL(file);
  const cleanup = () => {
    URL.revokeObjectURL(objectUrl);
  };

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error("Failed to decode image via HTMLImageElement."));
      element.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    if (width <= 0 || height <= 0) {
      cleanup();
      throw new Error("Decoded image has invalid dimensions.");
    }

    return { source: img, width, height, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

async function decodeImage(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => {
            bitmap.close();
          },
        };
      }
      bitmap.close();
    } catch {
      // Fall back to HTMLImageElement + Object URL below
    }
  }

  return decodeWithImageElement(file);
}

/**
 * Resizes and compresses a receipt image to JPEG in the browser.
 * Safely returns the original file unchanged if running outside a browser
 * canvas environment or if image decoding fails.
 */
export async function compressReceiptImage(
  file: File | Blob,
  options?: { maxDimension?: number; quality?: number }
): Promise<Blob> {
  if (typeof document === "undefined") {
    return file;
  }

  const maxDimension = Math.max(
    1,
    Math.round(options?.maxDimension ?? DEFAULT_MAX_DIMENSION)
  );
  const quality = Math.min(
    1,
    Math.max(0.1, options?.quality ?? DEFAULT_QUALITY)
  );

  let decoded: DecodedImage | null = null;
  try {
    decoded = await decodeImage(file);

    const scale = Math.min(
      1,
      maxDimension / Math.max(decoded.width, decoded.height)
    );
    const targetWidth = Math.max(1, Math.round(decoded.width * scale));
    const targetHeight = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return file;
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(decoded.source, 0, 0, targetWidth, targetHeight);

    const compressed = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
      } catch {
        resolve(null);
      }
    });

    canvas.width = 0;
    canvas.height = 0;

    return compressed ?? file;
  } catch {
    return file;
  } finally {
    decoded?.cleanup();
  }
}
