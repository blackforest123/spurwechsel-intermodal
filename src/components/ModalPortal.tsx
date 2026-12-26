import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

let openModalCount = 0;
let savedScrollY = 0;

function lockBodyScroll() {
  openModalCount += 1;
  if (openModalCount > 1) return;
  savedScrollY = window.scrollY;
  const html = document.documentElement;
  const body = document.body;
  html.classList.add('modal-open');
  body.style.overflow = 'hidden';
  // iOS Safari ignores overflow:hidden on body → pin body in place.
  body.style.position = 'fixed';
  body.style.top = `-${savedScrollY}px`;
  body.style.left = '0';
  body.style.right = '0';
  body.style.width = '100%';
}

function unlockBodyScroll() {
  openModalCount = Math.max(0, openModalCount - 1);
  if (openModalCount > 0) return;
  const html = document.documentElement;
  const body = document.body;
  html.classList.remove('modal-open');
  body.style.overflow = '';
  body.style.position = '';
  body.style.top = '';
  body.style.left = '';
  body.style.right = '';
  body.style.width = '';
  window.scrollTo(0, savedScrollY);
}

interface ModalPortalProps {
  children: ReactNode;
  onClose?: () => void;
}

/**
 * Renders modals directly into <body> (outside the map / sidebar stacking contexts),
 * locks page scroll and blocks map gestures while open, closes with Escape.
 */
export default function ModalPortal({ children, onClose }: ModalPortalProps) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeRef.current) closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      unlockBodyScroll();
    };
  }, []);

  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}
