import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react';

interface ModalContextValue {
  openModalCount: number;
  registerModal: (id: string) => void;
  unregisterModal: (id: string) => void;
  cropMode: boolean;
  setCropModeFlag: (active: boolean) => void;
}

const ModalContext = createContext<ModalContextValue>({
  openModalCount: 0,
  registerModal: () => {},
  unregisterModal: () => {},
  cropMode: false,
  setCropModeFlag: () => {},
});

export function ModalOpenProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [cropMode, setCropModeFlag] = useState(false);

  const registerModal = useCallback((id: string) => {
    setOpenIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const unregisterModal = useCallback((id: string) => {
    setOpenIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev));
  }, []);

  const value = useMemo<ModalContextValue>(
    () => ({
      openModalCount: openIds.length,
      registerModal,
      unregisterModal,
      cropMode,
      setCropModeFlag,
    }),
    [openIds.length, registerModal, unregisterModal, cropMode]
  );

  return <ModalContext.Provider value={value}>{children}</ModalContext.Provider>;
}

export function useModalOpen(): {
  anyModalOpen: boolean;
  cropMode: boolean;
  setCropModeFlag: (active: boolean) => void;
} {
  const ctx = useContext(ModalContext);
  return {
    anyModalOpen: ctx.openModalCount > 0,
    cropMode: ctx.cropMode,
    setCropModeFlag: ctx.setCropModeFlag,
  };
}

export function useRegisterModalOpen(open: boolean): void {
  const id = useId();
  const { registerModal, unregisterModal } = useContext(ModalContext);

  useEffect(() => {
    if (open) {
      registerModal(id);
      return () => unregisterModal(id);
    }
    unregisterModal(id);
    return undefined;
  }, [open, id, registerModal, unregisterModal]);
}
