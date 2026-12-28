/** A host that offers only what a test uses; the real host offers every capability. */
export function onlyCapabilities<T extends object>(used: NoInfer<Partial<T>>): T {
  return used as T;
}
