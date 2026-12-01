'use client';

import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';

type RegisterGuard = (isDirty: () => boolean) => () => void;

const CaseNavigationContext = createContext<{
  register: RegisterGuard | null;
  confirmNavigation: () => boolean;
}>({
  register: null,
  confirmNavigation: () => true,
});

export function CaseNavigationProvider({ children }: { children: ReactNode }) {
  const guards = useRef(new Set<() => boolean>());
  const register: RegisterGuard = useCallback(isDirty => {
    guards.current.add(isDirty);
    return () => { guards.current.delete(isDirty); };
  }, []);
  const confirmNavigation = useCallback(() =>
    !Array.from(guards.current).some(isDirty => isDirty()) ||
    window.confirm('You have unsaved changes in this case. Leave without saving?'), []);

  return (
    <CaseNavigationContext.Provider value={{ register, confirmNavigation }}>
      {children}
    </CaseNavigationContext.Provider>
  );
}

export function useCaseNavigation() {
  return useContext(CaseNavigationContext);
}

export function useCaseNavigationGuard(active: boolean, isDirty: () => boolean) {
  const { register } = useCaseNavigation();
  const dirtyRef = useRef(isDirty);
  useEffect(() => { dirtyRef.current = isDirty; });
  useEffect(() => {
    if (!active || !register) return;
    const unregister = register(() => dirtyRef.current());
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      unregister();
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [active, register]);
}
