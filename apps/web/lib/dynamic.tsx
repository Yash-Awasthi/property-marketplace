import { type ComponentType, lazy, type ReactNode, Suspense, useEffect, useState } from "react";

/**
 * Loads a part when it is first drawn. With ssr: false the server draws only what stands in for it meanwhile.
 * After `load` it is drawn at once, in one piece with what is around it.
 */
export default function dynamic<P extends object>(
  load: () => Promise<ComponentType<P>>,
  options?: { ssr?: false; meanwhile?: ReactNode },
) {
  const Part = lazy(() => load().then((part) => ({ default: part }))) as unknown as ComponentType<P>;
  let loaded: ComponentType<P> | undefined;
  // biome-ignore lint/correctness/noComponentHookFactories: each part is made once, when its file is read.
  function Dynamic(props: P) {
    const [Loaded] = useState(() => loaded);
    const [ready, setReady] = useState(options?.ssr !== false);
    useEffect(() => setReady(true), []);
    if (Loaded) return <Loaded {...props} />;
    return ready ? (
      <Suspense fallback={options?.meanwhile}>
        <Part {...props} />
      </Suspense>
    ) : (
      options?.meanwhile
    );
  }
  return Object.assign(Dynamic, {
    load: async () => {
      loaded = await load();
    },
  });
}
