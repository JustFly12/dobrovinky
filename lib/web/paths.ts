export const readerBasePath = process.env.DOBROVINKY_BUILD_BASE_PATH ?? '';

/** Mount an app-relative path used by a document link or a local asset. */
export function readerPath(path: string) {
  return readerBasePath + path;
}
