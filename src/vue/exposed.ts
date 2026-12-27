/** `defineComponent` can't see what `setup` passes to `expose()`, so template refs need it added. */
export type WithExposed<C extends abstract new (...args: any[]) => unknown, E> = C &
  (new (...args: any[]) => InstanceType<C> & E)
