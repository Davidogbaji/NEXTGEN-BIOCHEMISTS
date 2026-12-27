import { useCallback, useEffect, useRef } from 'react';
import type { ViolationType } from '../types/database';

interface UseExamLockdownOptions {
  enabled: boolean;
  requireFullscreen: boolean;
  disableCopyPaste: boolean;
  isSubmitting: boolean;
  onViolation: (type: ViolationType, description: string) => void;
  onFullscreenChanged?: (isFullscreen: boolean) => void;
}

/**
 * Enforces browser-level Strict Examination Lockdown restrictions:
 * - Visibility API (tab switch / hidden page)
 * - Window focus loss (blur)
 * - Fullscreen exit detection
 * - Right-click context menu & copy/cut/paste blocking
 * - Accidental page navigation (beforeunload & popstate)
 *
 * Note: Standard web browsers cannot OS-lock application switching on their own;
 * this hook pairs browser-level monitoring & server violation logging with optional
 * Safe Exam Browser (SEB) enforcement on the backend.
 */
export function useExamLockdown({
  enabled,
  requireFullscreen,
  disableCopyPaste,
  isSubmitting,
  onViolation,
  onFullscreenChanged,
}: UseExamLockdownOptions) {
  const lastFocusViolationAtRef = useRef<number>(0);
  const wasFullscreenRef = useRef<boolean>(Boolean(document.fullscreenElement));
  const filePickerActiveRef = useRef<boolean>(false);
  const filePickerGraceTimerRef = useRef<number | null>(null);
  const filePickerSafetyTimerRef = useRef<number | null>(null);

  const clearFilePickerTimers = useCallback(() => {
    if (filePickerGraceTimerRef.current !== null) {
      window.clearTimeout(filePickerGraceTimerRef.current);
      filePickerGraceTimerRef.current = null;
    }
    if (filePickerSafetyTimerRef.current !== null) {
      window.clearTimeout(filePickerSafetyTimerRef.current);
      filePickerSafetyTimerRef.current = null;
    }
  }, []);

  /**
   * Temporarily suspends focus/tab/fullscreen violation logging while the
   * student uses the OS native file picker or camera/gallery to attach scripts.
   */
  const beginFilePicker = useCallback(() => {
    clearFilePickerTimers();
    filePickerActiveRef.current = true;
    // Safety cap (3 minutes) in case a browser never emits focus/cancel on return
    filePickerSafetyTimerRef.current = window.setTimeout(() => {
      filePickerActiveRef.current = false;
      filePickerSafetyTimerRef.current = null;
    }, 180_000);
  }, [clearFilePickerTimers]);

  const endFilePicker = useCallback(
    (graceMs = 1500) => {
      clearFilePickerTimers();
      if (!filePickerActiveRef.current) return;
      filePickerGraceTimerRef.current = window.setTimeout(() => {
        filePickerActiveRef.current = false;
        filePickerGraceTimerRef.current = null;
      }, graceMs);
    },
    [clearFilePickerTimers],
  );

  const emitDebouncedFocusViolation = useCallback(
    (type: ViolationType, description: string) => {
      if (filePickerActiveRef.current) {
        return;
      }
      const now = Date.now();
      // Coalesce simultaneous visibilitychange + blur firing within 1200ms
      if (now - lastFocusViolationAtRef.current < 1200) {
        return;
      }
      lastFocusViolationAtRef.current = now;
      onViolation(type, description);
    },
    [onViolation],
  );

  const requestFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        wasFullscreenRef.current = true;
        onFullscreenChanged?.(true);
      }
    } catch {
      // Browser may block fullscreen outside direct user gesture; handled by overlay prompt
    }
  }, [onFullscreenChanged]);

  useEffect(() => {
    if (!enabled || isSubmitting) return;

    const handleVisibilityChange = () => {
      if (document.hidden && !filePickerActiveRef.current) {
        emitDebouncedFocusViolation(
          'tab_switch',
          'Student switched browser tabs or hid the examination page.',
        );
      }
    };

    const handleWindowBlur = () => {
      if (filePickerActiveRef.current) return;
      emitDebouncedFocusViolation(
        'window_blur',
        'Examination browser window lost focus.',
      );
    };

    const handleWindowFocus = () => {
      if (filePickerActiveRef.current) {
        endFilePicker(1800);
      }
    };

    const handlePageShow = () => {
      if (filePickerActiveRef.current) {
        endFilePicker(1800);
      }
    };

    const handleFullscreenChange = () => {
      const isFs = Boolean(document.fullscreenElement);
      onFullscreenChanged?.(isFs);
      if (
        requireFullscreen &&
        wasFullscreenRef.current &&
        !isFs &&
        !filePickerActiveRef.current
      ) {
        onViolation('fullscreen_exit', 'Student exited fullscreen examination mode.');
      }
      wasFullscreenRef.current = isFs;
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (!disableCopyPaste) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-file-upload-zone="true"]')) {
        return;
      }
      e.preventDefault();
      onViolation('context_menu', 'Right-click context menu attempt blocked.');
    };

    const handleCopyCutPaste = (e: ClipboardEvent) => {
      if (!disableCopyPaste) return;
      e.preventDefault();
      onViolation('copy_paste_attempt', `Clipboard action (${e.type}) attempted during lockdown.`);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!disableCopyPaste) return;
      const key = e.key.toLowerCase();
      const isMod = e.ctrlKey || e.metaKey;
      if (
        (isMod && ['c', 'v', 'x', 'p', 'u', 's'].includes(key)) ||
        key === 'f12' ||
        (e.ctrlKey && e.shiftKey && ['i', 'j', 'c'].includes(key))
      ) {
        e.preventDefault();
        onViolation(
          'copy_paste_attempt',
          `Restricted keyboard shortcut (${e.ctrlKey ? 'Ctrl+' : ''}${e.key}) blocked.`,
        );
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    const handlePopState = () => {
      window.history.pushState(null, '', window.location.href);
      onViolation('navigation_attempt', 'Attempted browser back/forward navigation during active exam.');
    };

    window.history.pushState(null, '', window.location.href);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopyCutPaste);
    document.addEventListener('cut', handleCopyCutPaste);
    document.addEventListener('paste', handleCopyCutPaste);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('popstate', handlePopState);

    return () => {
      clearFilePickerTimers();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopyCutPaste);
      document.removeEventListener('cut', handleCopyCutPaste);
      document.removeEventListener('paste', handleCopyCutPaste);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [
    enabled,
    requireFullscreen,
    disableCopyPaste,
    isSubmitting,
    emitDebouncedFocusViolation,
    endFilePicker,
    clearFilePickerTimers,
    onViolation,
    onFullscreenChanged,
  ]);

  return { requestFullscreen, beginFilePicker, endFilePicker };
}
