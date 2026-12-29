"use client";

import * as React from "react";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  HIDDEN_NOTES_LIMITS,
  HiddenNotesStorageError,
  type HiddenNotesStorage,
  type HiddenVaultMetadata,
} from "@/lib/contracts/hidden-notes";
import { hiddenPasswordInput } from "@/lib/contracts/hidden-notes-validation";
import {
  changeVaultPasswordCrypto,
  HiddenVaultCryptoError,
  isWebCryptoAvailable,
  setupVaultCrypto,
  unlockVaultCrypto,
  type HiddenVaultSessionKeys,
} from "@/lib/hidden-notes-crypto";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export type HiddenNotesDialogMode =
  | "setup"
  | "unlock"
  | "change-password"
  | "reset"
  | "unavailable"
  | "error";

export interface HiddenNotesUnlockDialogProps {
  open: boolean;
  mode: HiddenNotesDialogMode;
  /** Incremented by the workspace whenever the vault locks, resets, or changes in another tab. */
  invalidationToken?: number;
  onModeChange: (mode: HiddenNotesDialogMode) => void;
  onOpenChange: (open: boolean) => void;
  vaultMetadata: HiddenVaultMetadata | null;
  hiddenStorage: HiddenNotesStorage;
  setupSubtitle?: string | null;
  loadError?: string | null;
  onRetryLoad?: () => void;
  onSetupComplete: (
    vault: HiddenVaultMetadata,
    sessionKeys: HiddenVaultSessionKeys,
  ) => Promise<void> | void;
  onUnlockComplete: (
    vault: HiddenVaultMetadata,
    sessionKeys: HiddenVaultSessionKeys,
  ) => void;
  onChangePasswordComplete: (
    vault: HiddenVaultMetadata,
    sessionKeys: HiddenVaultSessionKeys,
  ) => void;
  /** Fired unconditionally when updateVault commits so peer tabs lock even if this tab locked mid-request. */
  onVaultPasswordCommitted?: (vault: HiddenVaultMetadata) => void;
  /** Fired unconditionally when resetVault commits so peer tabs lock even if this tab locked mid-request. */
  onVaultResetCommitted?: () => void;
  onResetComplete: () => void;
  finalFocus?: React.ComponentProps<typeof DialogContent>["finalFocus"];
}

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete: string;
  autoFocus?: boolean;
  disabled?: boolean;
  shown: boolean;
  onToggleShown: () => void;
  testId: string;
  toggleTestId: string;
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  autoFocus,
  disabled,
  shown,
  onToggleShown,
  testId,
  toggleTestId,
}: PasswordFieldProps) {
  return (
    <div className="grid gap-1.5">
      <label
        htmlFor={id}
        className="text-xs font-medium text-foreground"
      >
        {label}
      </label>
      <div className="relative flex items-center">
        <Input
          id={id}
          type={shown ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          disabled={disabled}
          data-testid={testId}
          className="h-9 pr-9"
        />
        <button
          type="button"
          onClick={onToggleShown}
          disabled={disabled}
          data-testid={toggleTestId}
          aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          title={shown ? "Hide password" : "Show password"}
          className="absolute right-1 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {shown ? (
            <EyeOff className="size-4" aria-hidden="true" />
          ) : (
            <Eye className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}

export function HiddenNotesUnlockDialog({
  open,
  mode,
  invalidationToken = 0,
  onModeChange,
  onOpenChange,
  vaultMetadata,
  hiddenStorage,
  setupSubtitle,
  loadError,
  onRetryLoad,
  onSetupComplete,
  onUnlockComplete,
  onChangePasswordComplete,
  onVaultPasswordCommitted,
  onVaultResetCommitted,
  onResetComplete,
  finalFocus,
}: HiddenNotesUnlockDialogProps) {
  const idPrefix = React.useId();
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [resetConfirmation, setResetConfirmation] = React.useState("");

  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = React.useState(false);

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const isMountedRef = React.useRef(true);
  const openRef = React.useRef(open);
  const invalidationTokenRef = React.useRef(invalidationToken);
  React.useLayoutEffect(() => {
    openRef.current = open;
    invalidationTokenRef.current = invalidationToken;
  }, [invalidationToken, open]);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const clearSecretsAndErrors = React.useCallback(() => {
    setPassword("");
    setConfirmPassword("");
    setCurrentPassword("");
    setResetConfirmation("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setShowCurrentPassword(false);
    setErrorMessage(null);
  }, []);

  const [prevMode, setPrevMode] = React.useState(mode);
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [prevInvalidationToken, setPrevInvalidationToken] = React.useState(invalidationToken);

  if (
    prevMode !== mode ||
    prevOpen !== open ||
    prevInvalidationToken !== invalidationToken
  ) {
    setPrevMode(mode);
    setPrevOpen(open);
    setPrevInvalidationToken(invalidationToken);
    setPassword("");
    setConfirmPassword("");
    setCurrentPassword("");
    setResetConfirmation("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setShowCurrentPassword(false);
    setErrorMessage(null);
    if (!open) {
      setIsSubmitting(false);
    }
  }

  const effectiveMode: HiddenNotesDialogMode =
    mode !== "error" && mode !== "reset" && !isWebCryptoAvailable()
      ? "unavailable"
      : mode;

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && isSubmitting) {
        return;
      }
      if (!nextOpen) {
        clearSecretsAndErrors();
      }
      onOpenChange(nextOpen);
    },
    [clearSecretsAndErrors, isSubmitting, onOpenChange],
  );

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const validated = hiddenPasswordInput.safeParse(password);
    if (!validated.success) {
      setErrorMessage(
        validated.error.issues[0]?.message ?? "Enter a valid password.",
      );
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    const startToken = invalidationTokenRef.current;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const { request, sessionKeys } = await setupVaultCrypto(validated.data);
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      const savedVault = await hiddenStorage.setupVault(request);
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      clearSecretsAndErrors();
      await onSetupComplete(savedVault, {
        ...sessionKeys,
        vaultId: savedVault.vaultId,
        keyVersion: savedVault.keyVersion,
      });
    } catch (error) {
      if (!isMountedRef.current) return;
      if (
        error instanceof HiddenNotesStorageError &&
        error.code === "VAULT_ALREADY_EXISTS"
      ) {
        setErrorMessage(
          "Hidden notes were already set up in another tab. Close and open Hidden notes again to unlock.",
        );
      } else if (
        error instanceof HiddenVaultCryptoError ||
        error instanceof HiddenNotesStorageError
      ) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Could not set up hidden notes. Try again.");
      }
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (password.length === 0) {
      setErrorMessage("Enter your password.");
      return;
    }

    const startToken = invalidationTokenRef.current;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      // Always fetch fresh vault metadata before deriving keys so an already-open
      // unlock dialog never accepts an old password after a cross-tab change/reset.
      const preStatus = await hiddenStorage.getVaultStatus();
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      if (!preStatus.configured) {
        onModeChange("setup");
        return;
      }
      const activeVault = preStatus.vault;

      const sessionKeys = await unlockVaultCrypto(password, activeVault);
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }

      // Re-verify vault identity and keyVersion after PBKDF2 derivation completes.
      const postStatus = await hiddenStorage.getVaultStatus();
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      if (!postStatus.configured) {
        onModeChange("setup");
        return;
      }
      if (
        postStatus.vault.vaultId !== activeVault.vaultId ||
        postStatus.vault.keyVersion !== activeVault.keyVersion
      ) {
        setErrorMessage(
          "The hidden notes password changed in another tab. Enter the current password.",
        );
        return;
      }

      clearSecretsAndErrors();
      onUnlockComplete(postStatus.vault, sessionKeys);
    } catch (error) {
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      if (error instanceof HiddenVaultCryptoError) {
        if (error.code === "INVALID_PASSWORD") {
          setErrorMessage("Incorrect password. Try again.");
        } else {
          setErrorMessage(error.message);
        }
      } else if (error instanceof HiddenNotesStorageError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Could not unlock hidden notes. Try again.");
      }
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (currentPassword.length === 0) {
      setErrorMessage("Enter your current password.");
      return;
    }
    const validated = hiddenPasswordInput.safeParse(password);
    if (!validated.success) {
      setErrorMessage(
        validated.error.issues[0]?.message ?? "Enter a valid new password.",
      );
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("New passwords do not match.");
      return;
    }

    const startToken = invalidationTokenRef.current;
    const expectedVaultId = vaultMetadata?.vaultId;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const status = await hiddenStorage.getVaultStatus();
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      if (!status.configured) {
        throw new HiddenNotesStorageError(
          "Hidden notes were reset in another tab.",
          "VAULT_NOT_CONFIGURED",
        );
      }
      if (expectedVaultId && status.vault.vaultId !== expectedVaultId) {
        throw new HiddenNotesStorageError(
          "Hidden notes were reset in another tab.",
          "VAULT_CONFLICT",
        );
      }

      const { request, sessionKeys } = await changeVaultPasswordCrypto(
        currentPassword,
        validated.data,
        status.vault,
      );
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      const updatedVault = await hiddenStorage.updateVault(request);
      // Always broadcast committed password rotation to peer tabs even if this tab
      // idle-locked or closed the dialog while the request was in flight.
      onVaultPasswordCommitted?.(updatedVault);
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      clearSecretsAndErrors();
      onChangePasswordComplete(updatedVault, {
        ...sessionKeys,
        vaultId: updatedVault.vaultId,
        keyVersion: updatedVault.keyVersion,
      });
    } catch (error) {
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      if (error instanceof HiddenVaultCryptoError) {
        if (error.code === "INVALID_PASSWORD") {
          setErrorMessage("Current password is incorrect.");
        } else {
          setErrorMessage(error.message);
        }
      } else if (error instanceof HiddenNotesStorageError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Could not update password. Try again.");
      }
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || resetConfirmation !== "RESET") return;

    const startToken = invalidationTokenRef.current;
    const expectedVaultId = vaultMetadata?.vaultId;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await hiddenStorage.resetVault(
        expectedVaultId ? { expectedVaultId } : undefined,
      );
      onVaultResetCommitted?.();
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      clearSecretsAndErrors();
      onResetComplete();
    } catch (error) {
      if (
        !isMountedRef.current ||
        !openRef.current ||
        startToken !== invalidationTokenRef.current
      ) {
        return;
      }
      if (error instanceof HiddenNotesStorageError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Could not reset hidden notes. Try again.");
      }
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={!isSubmitting}
        finalFocus={finalFocus}
        className="workspace-scrollbar sm:max-w-md max-h-[calc(100dvh-2rem)] min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain gap-0 border-border dark:border-white/12 bg-popover p-0"
        data-testid="hidden-notes-dialog"
        data-dialog-mode={effectiveMode}
      >
        {effectiveMode === "unavailable" && (
          <>
            <div className="grid min-w-0 gap-4 p-5">
              <DialogHeader className="min-w-0 gap-3">
                <span
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-amber-600/30 bg-amber-500/12 text-amber-700 dark:border-amber-300/30 dark:text-amber-300"
                  aria-hidden="true"
                >
                  <ShieldAlert className="size-5" />
                </span>
                <div className="grid gap-1">
                  <DialogTitle className="text-lg font-semibold tracking-tight">
                    Hidden notes unavailable
                  </DialogTitle>
                  <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
                    Hidden notes encrypt content locally in your browser using Web
                    Crypto, which requires a secure context (HTTPS, localhost, or
                    a loopback address such as 127.0.0.1 or [::1]).
                  </DialogDescription>
                </div>
              </DialogHeader>
              <div
                role="status"
                className="rounded-lg border border-border bg-muted/45 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground dark:border-white/10 dark:bg-white/[0.03]"
              >
                Open Note It! over <strong className="font-medium text-foreground">HTTPS</strong>,{" "}
                <strong className="font-medium text-foreground">localhost</strong>,{" "}
                <strong className="font-medium text-foreground">127.0.0.1</strong>, or{" "}
                <strong className="font-medium text-foreground">[::1]</strong> to set up,
                unlock, or move notes into Hidden notes.
              </div>
            </div>
            <DialogFooter className="mx-0 mb-0 bg-muted/60">
              <Button type="button" onClick={() => handleOpenChange(false)}>
                Close
              </Button>
            </DialogFooter>
          </>
        )}

        {effectiveMode === "error" && (
          <>
            <div className="grid min-w-0 gap-4 p-5">
              <DialogHeader className="min-w-0 gap-3">
                <span
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-destructive/30 bg-destructive/12 text-destructive"
                  aria-hidden="true"
                >
                  <AlertTriangle className="size-5" />
                </span>
                <div className="grid gap-1">
                  <DialogTitle className="text-lg font-semibold tracking-tight">
                    Could not open hidden notes
                  </DialogTitle>
                  <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
                    {loadError ??
                      "Hidden notes storage is currently unavailable. Try again in a moment."}
                  </DialogDescription>
                </div>
              </DialogHeader>
            </div>
            <DialogFooter className="mx-0 mb-0 bg-muted/60">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
              >
                Close
              </Button>
              {onRetryLoad && (
                <Button type="button" onClick={onRetryLoad}>
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Try again
                </Button>
              )}
            </DialogFooter>
          </>
        )}

        {effectiveMode === "setup" && (
          <form onSubmit={(e) => { void handleSetupSubmit(e); }} noValidate>
            <div className="grid min-w-0 gap-4 p-5">
              <DialogHeader className="min-w-0 gap-3">
                <span
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/70 text-foreground dark:border-white/12 dark:bg-white/[0.06]"
                  aria-hidden="true"
                >
                  <Lock className="size-5" />
                </span>
                <div className="grid gap-1">
                  <DialogTitle className="text-lg font-semibold tracking-tight">
                    Set up hidden notes
                  </DialogTitle>
                  <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
                    {setupSubtitle ??
                      "Choose a password to encrypt and protect your separate hidden canvas."}
                  </DialogDescription>
                </div>
              </DialogHeader>

              <div className="grid gap-3">
                <PasswordField
                  id={`${idPrefix}-setup-password`}
                  label="New password"
                  value={password}
                  onChange={(v) => {
                    setPassword(v);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder={`At least ${HIDDEN_NOTES_LIMITS.passwordMinLength} characters`}
                  autoComplete="new-password"
                  autoFocus
                  disabled={isSubmitting}
                  shown={showPassword}
                  onToggleShown={() => setShowPassword((prev) => !prev)}
                  testId="hidden-setup-password"
                  toggleTestId="hidden-setup-password-toggle"
                />

                <PasswordField
                  id={`${idPrefix}-setup-confirm`}
                  label="Confirm password"
                  value={confirmPassword}
                  onChange={(v) => {
                    setConfirmPassword(v);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Re-enter password"
                  autoComplete="new-password"
                  disabled={isSubmitting}
                  shown={showConfirmPassword}
                  onToggleShown={() => setShowConfirmPassword((prev) => !prev)}
                  testId="hidden-setup-confirm"
                  toggleTestId="hidden-setup-confirm-toggle"
                />
              </div>

              <div
                role="note"
                className="flex items-start gap-2 rounded-lg border border-amber-600/25 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-950 dark:border-amber-300/25 dark:bg-amber-500/10 dark:text-amber-100"
              >
                <ShieldAlert
                  className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-300"
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  There is no password recovery. If you forget this password, you
                  can only reset hidden notes, which permanently deletes them.
                </span>
              </div>

              {errorMessage && (
                <p
                  role="alert"
                  data-testid="hidden-dialog-error"
                  className="text-xs font-medium text-destructive"
                >
                  {errorMessage}
                </p>
              )}
            </div>

            <DialogFooter className="mx-0 mb-0 bg-muted/60">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => handleOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                data-testid="hidden-setup-submit"
              >
                {isSubmitting ? (
                  <>
                    <Loader2
                      className="size-3.5 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                    Setting up…
                  </>
                ) : (
                  <>
                    <Lock className="size-3.5" aria-hidden="true" />
                    Set up hidden notes
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}

        {effectiveMode === "unlock" && (
          <form onSubmit={(e) => { void handleUnlockSubmit(e); }} noValidate>
            <div className="grid min-w-0 gap-4 p-5">
              <DialogHeader className="min-w-0 gap-3">
                <span
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/70 text-foreground dark:border-white/12 dark:bg-white/[0.06]"
                  aria-hidden="true"
                >
                  <Lock className="size-5" />
                </span>
                <div className="grid gap-1">
                  <DialogTitle className="text-lg font-semibold tracking-tight">
                    Unlock hidden notes
                  </DialogTitle>
                  <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
                    Enter your password to open the separate canvas.
                  </DialogDescription>
                </div>
              </DialogHeader>

              <PasswordField
                id={`${idPrefix}-unlock-password`}
                label="Password"
                value={password}
                onChange={(v) => {
                  setPassword(v);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="Enter password"
                autoComplete="current-password"
                autoFocus
                disabled={isSubmitting}
                shown={showPassword}
                onToggleShown={() => setShowPassword((prev) => !prev)}
                testId="hidden-unlock-password"
                toggleTestId="hidden-unlock-password-toggle"
              />

              {errorMessage && (
                <p
                  role="alert"
                  data-testid="hidden-dialog-error"
                  className="text-xs font-medium text-destructive"
                >
                  {errorMessage}
                </p>
              )}

              <div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="hidden-forgot-reset-link"
                  onClick={() => onModeChange("reset")}
                  className="text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded disabled:opacity-50"
                >
                  Forgot password? Reset hidden notes…
                </button>
              </div>
            </div>

            <DialogFooter className="mx-0 mb-0 bg-muted/60">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => handleOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                data-testid="hidden-unlock-submit"
              >
                {isSubmitting ? (
                  <>
                    <Loader2
                      className="size-3.5 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                    Unlocking…
                  </>
                ) : (
                  <>
                    <LockOpen className="size-3.5" aria-hidden="true" />
                    Unlock
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}

        {effectiveMode === "change-password" && (
          <form onSubmit={(e) => { void handleChangePasswordSubmit(e); }} noValidate>
            <div className="grid min-w-0 gap-4 p-5">
              <DialogHeader className="min-w-0 gap-3">
                <span
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/70 text-foreground dark:border-white/12 dark:bg-white/[0.06]"
                  aria-hidden="true"
                >
                  <KeyRound className="size-5" />
                </span>
                <div className="grid gap-1">
                  <DialogTitle className="text-lg font-semibold tracking-tight">
                    Change hidden notes password
                  </DialogTitle>
                  <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
                    Enter your current password and choose a new password (
                    {HIDDEN_NOTES_LIMITS.passwordMinLength}–
                    {HIDDEN_NOTES_LIMITS.passwordMaxLength} characters).
                  </DialogDescription>
                </div>
              </DialogHeader>

              <div className="grid gap-3">
                <PasswordField
                  id={`${idPrefix}-current-password`}
                  label="Current password"
                  value={currentPassword}
                  onChange={(v) => {
                    setCurrentPassword(v);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Enter current password"
                  autoComplete="current-password"
                  autoFocus
                  disabled={isSubmitting}
                  shown={showCurrentPassword}
                  onToggleShown={() => setShowCurrentPassword((prev) => !prev)}
                  testId="hidden-change-current"
                  toggleTestId="hidden-change-current-toggle"
                />

                <PasswordField
                  id={`${idPrefix}-new-password`}
                  label="New password"
                  value={password}
                  onChange={(v) => {
                    setPassword(v);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder={`At least ${HIDDEN_NOTES_LIMITS.passwordMinLength} characters`}
                  autoComplete="new-password"
                  disabled={isSubmitting}
                  shown={showPassword}
                  onToggleShown={() => setShowPassword((prev) => !prev)}
                  testId="hidden-change-new"
                  toggleTestId="hidden-change-new-toggle"
                />

                <PasswordField
                  id={`${idPrefix}-confirm-new-password`}
                  label="Confirm new password"
                  value={confirmPassword}
                  onChange={(v) => {
                    setConfirmPassword(v);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
                  disabled={isSubmitting}
                  shown={showConfirmPassword}
                  onToggleShown={() => setShowConfirmPassword((prev) => !prev)}
                  testId="hidden-change-confirm"
                  toggleTestId="hidden-change-confirm-toggle"
                />
              </div>

              {errorMessage && (
                <p
                  role="alert"
                  data-testid="hidden-dialog-error"
                  className="text-xs font-medium text-destructive"
                >
                  {errorMessage}
                </p>
              )}
            </div>

            <DialogFooter className="mx-0 mb-0 bg-muted/60">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => handleOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                data-testid="hidden-change-submit"
              >
                {isSubmitting ? (
                  <>
                    <Loader2
                      className="size-3.5 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                    Updating…
                  </>
                ) : (
                  <>
                    <KeyRound className="size-3.5" aria-hidden="true" />
                    Update password
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}

        {effectiveMode === "reset" && (
          <form onSubmit={(e) => { void handleResetSubmit(e); }} noValidate>
            <div className="grid min-w-0 gap-4 p-5">
              <DialogHeader className="min-w-0 gap-3">
                <span
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-destructive/30 bg-destructive/12 text-destructive"
                  aria-hidden="true"
                >
                  <Trash2 className="size-5" />
                </span>
                <div className="grid gap-1">
                  <DialogTitle className="text-lg font-semibold tracking-tight">
                    Reset hidden notes?
                  </DialogTitle>
                  <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
                    This permanently deletes all hidden notes and removes your
                    hidden notes password. Main canvas notes are not affected.
                  </DialogDescription>
                </div>
              </DialogHeader>

              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive"
              >
                <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0">
                  All hidden notes will be permanently deleted and cannot be
                  recovered.
                </span>
              </div>

              <div className="grid gap-1.5">
                <label
                  htmlFor={`${idPrefix}-reset-confirm`}
                  className="text-xs font-medium text-foreground"
                >
                  Type <span className="font-mono font-semibold">RESET</span> to confirm
                </label>
                <Input
                  id={`${idPrefix}-reset-confirm`}
                  type="text"
                  value={resetConfirmation}
                  onChange={(e) => {
                    setResetConfirmation(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="RESET"
                  autoComplete="off"
                  autoFocus
                  disabled={isSubmitting}
                  data-testid="hidden-reset-confirm-input"
                  className="h-9 font-mono"
                />
              </div>

              {errorMessage && (
                <p
                  role="alert"
                  data-testid="hidden-dialog-error"
                  className="text-xs font-medium text-destructive"
                >
                  {errorMessage}
                </p>
              )}
            </div>

            <DialogFooter className="mx-0 mb-0 bg-muted/60">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => handleOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={isSubmitting || resetConfirmation !== "RESET"}
                data-testid="hidden-reset-submit"
              >
                {isSubmitting ? (
                  <>
                    <Loader2
                      className="size-3.5 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                    Resetting…
                  </>
                ) : (
                  <>
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    Reset hidden notes
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
